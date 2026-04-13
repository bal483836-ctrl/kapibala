# kapibala — Backend

Fastify 4 · Prisma 5 · PostgreSQL 16 · Redis 7 · BullMQ · WebSocket

```
src/
├─ index.ts         # buildApp() — all plugins + routes
├─ cluster.ts       # node:cluster primary / worker fork
├─ config/          # Zod env schema
├─ db/              # Prisma + Redis clients
├─ services/        # auth, ai, sms
├─ routes/
│  ├─ auth.ts       # /api/auth/*
│  ├─ user.ts       # /api/users/*
│  ├─ post.ts       # /api/posts/*
│  ├─ note.ts       # /api/notes/*
│  ├─ resources.ts  # models / datasets / tools / videos / skills / mcp
│  ├─ learn.ts      # learning tracks + progress
│  ├─ wallet.ts     # balance / transactions / topup / withdraw
│  ├─ ai.ts         # /api/ai/chat, /ai/ghost, /ai/chat/stream (SSE)
│  ├─ search.ts     # /api/search
│  ├─ notification.ts
│  ├─ upload.ts     # multipart upload + avatar
│  └─ ws.ts         # WebSocket presence + DM broadcast
└─ types/           # ambient types
```

## 配置

见 `.env.example` — 所有密钥都有开发默认值。真实部署请务必替换 `JWT_SECRET`、`JWT_REFRESH_SECRET`。

## 常用命令

```bash
npm run dev                   # tsx watch
npm run build && npm start    # 生产启动（单进程）
npm run start:cluster         # 多进程启动（占满所有核心）
npm run prisma:migrate        # dev 迁移
npm run prisma:deploy         # 生产迁移
npm run prisma:seed           # 填入示例数据
```

## 性能取向

- `@fastify/compress` 压缩 ≥ 1KB 响应
- `@fastify/rate-limit` 走 Redis，支持多进程共享
- 热路径缓存：`/posts/hot`、`/posts/trending-tags`、`/users/me/stats`
- Prisma 索引：GIN on `tags[]`, 组合索引 (`authorId, updatedAt`)、`(userId, read, createdAt)`
- Cluster 模式（`dist/cluster.js`）按 CPU 核心 fork 子进程

## AI 路由

模型前缀自动选择 provider：

| 前缀 | Provider |
| --- | --- |
| `deepseek*`                | DeepSeek |
| `gpt*`, `openai*`, `o*`    | OpenAI |
| `claude*`                  | Anthropic |
| 其它 / 无 key               | Mock（开发兜底） |

## 扩容建议

- `docker compose up --scale api=4`：多个 API 实例共享 Redis 做 rate limit + WebSocket 广播。
- Postgres `max_connections=400`（默认 compose 已设）+ PgBouncer (推荐).
- BullMQ 队列（图像处理、邮件、抓取）可独立作为 `worker` 服务运行。
