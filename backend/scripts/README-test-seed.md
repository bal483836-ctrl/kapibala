# 测试账号 / 内容 端到端种子 & 测试

两个脚本配合使用，模拟「3 个真实创作者注册 → 发布内容 → 后台审核通过 → 用户互动」的完整链路。

## 文件

| 脚本 | 作用 |
| --- | --- |
| `seed-test-accounts-content.mjs` | 创建 3 个测试账号，登录后通过 REST API 提交 Post / Resource / Idea，再以 admin 身份逐条审核通过 |
| `test-test-accounts-flow.mjs` | 以测试账号身份验证公开列表、详情、点赞 / 收藏 / 评论、模型下载、审核 suggest-then-publish 流程 |

## 测试账号（密码均为 `Test@2026Pass`，角色 CREATOR）

| 用户名 | 昵称 | 定位 |
| --- | --- | --- |
| `tester_alpha` | Alpha · AI 研究员 | LLM 推理 / 量化 / 本地部署 |
| `tester_beta`  | Beta · 数据科学家 | RAG / 数据集 / 评测 |
| `tester_gamma` | Gamma · 全栈工程师 | Agent / MCP / 工具 |

每个账号都生成了真实主题的：Post × 2、Model、Dataset、Tool、Skill、MCP、Idea，以及 2 条 Service 商单（tester_beta 一条 RAG 诊断咨询、tester_gamma 一条 MCP 定制开发）。总计 6 + 4 + 4 + 3 + 3 + 3 + 3 + 2 = 28 条内容。

## 使用前提

- PostgreSQL + Redis 已启动
- 后端 dev server 正在运行：

  ```bash
  cd backend
  pnpm dev   # 监听 :4000
  ```

## 跑种子

```bash
cd backend
node scripts/seed-test-accounts-content.mjs
# 可选自定义：API_BASE / ADMIN_USERNAME / ADMIN_PASSWORD
```

幂等：复跑会重新创建一组新内容（不删旧的）。若需清空再跑，可执行：

```sql
DELETE FROM "Post"             WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Model"            WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Dataset"          WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Tool"             WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Skill"            WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "McpServer"        WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Idea"             WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "Service"          WHERE "authorId" IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
DELETE FROM "SearchProjection" WHERE "ownerId"  IN (SELECT id FROM "User" WHERE username LIKE 'tester_%');
```

## 跑测试

```bash
node scripts/test-test-accounts-flow.mjs
# DEBUG_API=1 node ... 可打印每个 HTTP 调用的状态码 / 响应
```

期望：「通过: 44，失败: 0」。

## 真实素材

封面图从 GitHub avatars 下载到 `backend/uploads/seed-test/`，同步写入 `Upload` 表。
跑种子时若网络受限下载失败，会自动降级为 `cover=null`。

## 顺带修复

`backend/src/routes/admin.ts` 的资源审核路由有两处口径与公开列表不一致：

1. **Tool**：`GET /tools` 以 `Tool.status='published'` 为真源 → 工具审核通过后不出现在广场。
   修复：tool 审核同步把 `Tool.status` 更新为 `published / paused / rejected / suggested`。
2. **Service**：`GET /services` 同时按 `status='ACTIVE' AND reviewStatus='approved'` 过滤；
   原 admin 路由只更新了 `status`，没动 `reviewStatus`，导致审核通过的服务仍然不可见。
   修复：service 审核同步更新 `reviewStatus`（approved / rejected / suggested）。
