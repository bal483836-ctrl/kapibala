# Kapibala 部署上线清单

> 面向「全新服务器 + 全新数据库」的可落地部署清单。
> 每条都已对照仓库真实配置（docker-compose.yml / .env.example / SETUP_REQUIRED.md / prisma/migrations）。
> 配合 `SETUP_REQUIRED.md`（外部密钥申请）一起看。

---

## 0. 关键前提：从哪个分支部署

务必部署包含「迁移历史修复」的分支（含 `20260422125000_create_idea_table` 等迁移）。
旧分支缺这些迁移，`migrate deploy` 会报 `relation "Idea" does not exist`。

---

## 1. 数据库初始化（最关键，务必按此做）

⚠️ **不要直接依赖 `prisma migrate deploy` 建库。** 本仓库有 **14 张表**（Service / Column /
BankAccount / WithdrawalRequest / RewardRecord / SettlementLedger / UserVerification 等）
早期经 `prisma db push` 引入、未补创建迁移，全新库上 `migrate deploy` 会中途失败
（例：`relation "Service" does not exist`）。

✅ **可靠初始化流程（已在临时 Postgres 实测通过）：**

```bash
cd backend
export DATABASE_URL=...            # 指向直连库（非 pgbouncer，建库要直连）
export DATABASE_DIRECT_URL=$DATABASE_URL

# 1) 按 schema 建全表（schema.prisma 是完整正确的源头）
npx prisma db push --skip-generate

# 2) 把全部迁移标记为已应用（baseline），避免之后 migrate deploy 重复执行
for d in prisma/migrations/*/; do
  name=$(basename "$d"); [ "$name" = "migration_lock.toml" ] && continue
  npx prisma migrate resolve --applied "$name"
done

# 3) 验证：应显示 "Database schema is up to date!"
npx prisma migrate status

# 4) 灌种子（仅首次；生产建议改掉演示账号，见第 6 节）
npx tsx prisma/seed.ts
```

做完后 docker-compose 里的 `migrate` 服务（`prisma migrate deploy`）会变成「无待执行」空跑，
今后新增的迁移仍能正常增量应用。

> 数据库扩展：`infra/postgres/init.sql` 会建 `uuid-ossp / pg_trgm / btree_gin / unaccent`
> 等扩展。用托管 PG（RDS/Supabase）时确认这些扩展可用。

---

## 2. 必填环境变量（缺了起不来）

参照 `backend/.env.example`，生产至少配置：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | 运行时连接串；高并发建议指向 **pgbouncer**（端口 6432），代码会自动加 `pgbouncer=true` |
| `DATABASE_DIRECT_URL` | 直连库；用于迁移/建库（绕过 pgbouncer） |
| `REDIS_URL` | 必填，限流 / pub-sub / 缓存 / 短信验证码 |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | **务必改成强随机值**，不要用 .env.example 默认值 |
| `CORS_ORIGIN` | 生产站点域名（逗号分隔） |
| `SMS_PROVIDER` + 密钥 | **注册依赖**，见第 3 节 |
| `AI_DEEPSEEK_KEY`（及其它） | 不配则 AI 走 mock 占位，见第 4 节 |

校验：`GET /api/readyz` 应返回 postgres、redis 均 `fulfilled`；`GET /api/health` 存活探针。

---

## 3. 注册可用：必须接真实短信

`SMS_PROVIDER=mock` 时验证码只打到后端日志，**真实用户无法注册/登录**。
上线前在 `backend/.env` 配 `SMS_PROVIDER=aliyun|tencent` + `SMS_ACCESS_KEY/SECRET/SIGN_NAME/TEMPLATE`。

> 注意：`backend/src/services/sms.ts` 对 aliyun/tencent 的真实调用此前留有 TODO，
> 上线前需确认其已接通（见 SETUP_REQUIRED.md）。

---

## 4. AI 功能保留

- 至少配一家：`AI_DEEPSEEK_KEY`（推荐）。不配则所有 AI 回退 mock 占位文本。
- 多 Key 负载/容错：`AI_DEEPSEEK_KEY` 可配多把（代码内置 Key 池：加权轮询 + RPM 限流 + 失败熔断）。
- 成本统计：配 `AI_PRICE_*` 价格常量，否则钱包按 0 元记账。
- 校验：`GET /api/ai/models` 的 items 含真实 provider（非仅 `mock`）。

---

## 5. 数据不丢失（备份与卷）

- docker-compose 用命名卷持久化：`postgres_data / redis_data / uploads_data`。
  **务必把这些卷挂到可靠磁盘并纳入备份**，重建容器不丢数据。
- **数据库备份**：托管 PG 开启自动备份 + PITR；自建则 `pg_dump` 定时（如每日）+ 异地保存。
- **上传文件**：`uploads_data` 建议改用对象存储（S3）或单独备份。
- 应用层数据安全已加固：笔记保存失败不再静默丢数据（并发冲突显式提示）；
  钱包扣款/提现行级锁防透支、回调幂等防重复入账（见本次提交）。

---

## 6. 安全（上线前必做）

- 改 `JWT_SECRET` / `JWT_REFRESH_SECRET` 为强随机。
- **处理种子演示账号**：seed 会创建 `admin/admin`、`admin12138/admin12138`、`kapibala/kapibala123`
  等弱口令管理员账号。生产环境务必删除或改强密码，否则等于后台敞开。
- 数据库只读分析账号 `kapibala_readonly` 的默认密码（init.sql）需修改。
- nginx 配 HTTPS（证书）；`CORS_ORIGIN` 收紧到真实域名。

---

## 7. 多人并发（1000+）

- **连接池**：`DATABASE_URL` 指向 pgbouncer（compose 已含 `pgbouncer` 服务，transaction 模式）；
  按 `api 实例数 × Prisma connection_limit` 不超过 PG `max_connections` 来配比。
- **多进程/多实例**：用 `node dist/cluster.js`（按 CPU 核数 fork + 自动重启），
  或起多个 `api` 容器副本；状态走 Redis pub-sub，可水平扩展。
- **异步任务**：`worker` 服务（BullMQ）需常驻，处理通知/搜索投影等。
- 并发安全已加固：计数器原子 increment、点赞/关注幂等、钱包行锁。

---

## 8. 前端配置

- 同源部署（推荐）：经 nginx 反代 `/api`，前端 `VITE_API_BASE` 留空即可（走相对路径，无跨域）。
- 跨域直连后端：`VITE_API_BASE` 必须带 `/api`（如 `https://api.example.com/api`），
  否则学习树等 SSE 流式接口会 404（已统一用 `getApiBase()` 兜底）。

---

## 9. 上线冒烟测试（部署后逐项点）

- [ ] `GET /api/readyz` → postgres/redis fulfilled
- [ ] 新手机号注册 → 收到真实短信验证码 → 登录成功
- [ ] 发帖 / 点赞（连点不报错）/ 评论 / 关注
- [ ] 笔记：编辑→自动保存"已保存"；含数学公式的 LaTeX 笔记预览正常（不丢格式）
- [ ] 学习树：对话规划反问出选项按钮、流式生成节点内容、生成测验
- [ ] 钱包：充值回调入账一次（不重复）、提现冻结、管理员审核
- [ ] AI：助手返回真实模型回答（非"模拟回复"）
