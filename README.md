# kapibala 社区 🦫

> 商业级 · 前后端分离 · 面向 1000+ 并发的 AI 学习型社区。

本仓库包含三部分：

| 目录 | 描述 |
| --- | --- |
| `frontend/` | Vue 3 + Vite + Pinia 前端，严格还原原型设计语言（像素级），内置 WebGPU 本地推理（笔记 Ghost Text） |
| `backend/`  | Fastify + Prisma + PostgreSQL + Redis 后端，JWT 鉴权、多模型路由、WebSocket 实时、BullMQ 异步任务 |
| `infra/`    | 反向代理 / 负载均衡 / 部署脚本 |

原型稿：`kapibala-fixe-learn-optimized (4).html`
产品需求：`2024-03-30-aiknowledge-platform-prd.md`

---

## 🚀 一键启动

```bash
cp backend/.env.example backend/.env     # 填写你的密钥（或直接用默认值本地跑）
cp frontend/.env.example frontend/.env
docker compose up -d --build              # 启动 postgres / redis / api / frontend / nginx
docker compose exec api npx prisma migrate deploy
docker compose exec api npm run prisma:seed
```

访问：

- 站点首页：`http://localhost`
- API Swagger（开发模式）：`http://localhost:4000/docs`

演示账户（种子数据）：

**推荐这三个开箱即用的账号（角色清晰）：**

| 用户名 | 密码 | 角色 |
| --- | --- | --- |
| `admin01` | `admin123456` | ADMIN，演示管理员（可进后台 `/admin`） |
| `creator01` | `creator123456` | CREATOR，演示创作者（发文章/视频/服务） |
| `user01` | `user123456` | USER，演示普通用户（已预置收藏与笔记） |

其它历史演示账号（仍可用）：

| 用户名 | 密码 | 角色 |
| --- | --- | --- |
| `admin12138` | `admin12138` | ADMIN，前端登录弹窗“一键填入”的官方测试账号 |
| `admin` | `admin` | ADMIN，超级管理员 |
| `kapibala` | `kapibala123` | ADMIN，官方演示账号 |
| `linshu` / `antonio` / `wenqing` / `soma` | `kapibala123` | CREATOR，创作者演示账号 |

> 👉 第一次在本地跑、想看「从拉代码到登录」的完整图文步骤，见 [`LOCAL_DEV_VSCODE.md`](./LOCAL_DEV_VSCODE.md)。

如果登录或帖子接口返回 `503 Service Unavailable`，通常不是密码错误，而是数据库连接或结构未就绪。请先确认 `backend/.env` 中 `DATABASE_URL` 指向已启动的服务：默认直连 `localhost:5432`；只有在启动了 `docker compose up -d pgbouncer` 后才应使用 `localhost:6432`。随后在 `backend` 执行 `pnpm db:sync` 并重启 `pnpm dev`。

## 🧱 本地开发

```bash
# 1 启动基础设施
# 本地 .env.example 默认让 API 直连 PostgreSQL :5432，因此只需启动 postgres 与 redis。
# 如果你的 DATABASE_URL 改成了 localhost:6432，请同时启动 pgbouncer。
docker compose up -d postgres redis

# 2 后端
cd backend
pnpm install
cp .env.example .env                     # 首次本地开发需要；已有 .env 时请检查 DATABASE_URL 端口
pnpm db:setup                            # 本地推荐：prisma db push + generate + 写入演示数据（含 3 个账号）
pnpm dev                                 # 热重载在 :4000

# 说明：本地用 `db push` 直接以 schema 同步表结构，绕过不完整的迁移历史，最省心。
# （仓库迁移链尚不完整，详见 LOCAL_DEV_VSCODE.md 末尾「迁移说明」。）

# 3 前端
cd ../frontend
pnpm install
pnpm dev                                 # 热重载在 :5173
```

## 🧠 架构要点

- **水平扩展**：`docker compose up --scale api=4`，所有 replica 共享 Redis（rate-limit + pub/sub + 会话）。
- **缓存策略**：热帖 / 趋势标签 / 用户统计在 Redis 中短 TTL 缓存。
- **连接池**：Postgres `max_connections=400`，Prisma 默认连接池可按需扩容。
- **WebSocket 广播**：跨节点通过 `kpbl:push` 频道广播，本地投递 + 跨进程中继。
- **像素级还原**：原型 CSS 原封导入 (`frontend/src/styles/prototype.css`)，Vue 组件匹配相同 class 名。
- **WebGPU**：笔记编辑器使用 compute shader 做 on-device Ghost Text，JS n-gram 作为降级。

## 🔐 安全

- Argon2 密码哈希、JWT access/refresh 轮换、HttpOnly refresh cookie。
- `@fastify/helmet`、CORS 白名单、Redis 支持的分布式 rate limit。
- 所有对外请求通过 Zod 校验；Prisma 参数化查询防 SQL 注入。

## 📄 License

MIT © kapibala community
