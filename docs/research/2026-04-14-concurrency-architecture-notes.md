# 2026-04-14 并发与商业化架构研究摘记

## 已核实现状

当前项目已经具备可作为商业级底座继续演进的核心形态：前端为 Vue 3 + Vite，后端为 Fastify + Prisma + PostgreSQL + Redis，并已通过 Nginx 反向代理形成前后端分离部署；`docker-compose.yml` 已明确支持横向扩容 API 副本，Redis 被同时用于限流、缓存、发布订阅与实时状态共享，PostgreSQL 当前 `max_connections` 设为 400，适合作为首阶段 1000 人在线目标的基础，但仍需进一步补齐连接池、异步任务隔离、压测和监控闭环。

## 外部资料关键结论

### 1. Prisma + PgBouncer

根据 Prisma 官方文档，Prisma 在生产环境配合 PgBouncer 使用时，**PgBouncer 必须运行在 transaction mode**，这是 Prisma Client 正常工作的前提。[1]

同时，Prisma 官方指出：若 PgBouncer 版本低于 1.21.0，可在连接串中增加 `pgbouncer=true`；而在 **PgBouncer 1.21.0 及以上版本，官方建议不要再默认设置该参数**。[1]

文档还明确说明，**Prisma Migrate 不应通过 PgBouncer 执行**，而应保留一条直连数据库的 `DIRECT_URL` 给 Prisma CLI 使用，运行时查询流量再走连接池地址。这意味着本项目若面向 1000 人在线目标升级数据库连接治理，需将“运行时连接”与“迁移/管理连接”分离设计。[1]

### 2. Stripe Webhook 商业级原则

Stripe 官方文档说明，Webhook 事件会通过 HTTPS 发送到应用的回调端点，用于驱动支付成功、争议、定期扣费等异步事件处理。[2]

结合 Stripe 官方的 Webhook 文档，支付链路的商业级落地至少要满足以下原则：

| 主题 | 关键要求 | 对本项目的影响 |
| --- | --- | --- |
| 回调入口 | 必须提供 HTTPS Webhook 端点 | 后端需建立正式支付回调路由与验签流程 |
| 事件处理 | 以事件为中心做异步处理 | 钱包充值、订单确认、退款/提现状态更新不能只靠前端轮询 |
| 安全校验 | 必须校验 Webhook 签名 | 不能仅依据客户端传参认定支付成功 |
| 响应模式 | 应快速确认接收，再异步执行业务处理 | 要引入队列/任务处理，避免长事务阻塞回调 |
| 幂等控制 | 相同事件重复投递时不能重复入账 | 需要事件日志、唯一约束、幂等键与状态机 |

## 对当前项目的直接规划启发

第一阶段若要以“1000 人同时在线 + 后续可扩展”为目标，架构层面建议优先落地以下底座：

1. 引入 **PgBouncer / 连接池治理**，并把 Prisma 运行时连接与迁移连接拆开。
2. 将 **BullMQ worker 从 API 进程进一步解耦**，把支付回调、通知、搜索投影、重任务处理迁移到异步消费者。
3. 为高频接口建立更明确的 **缓存、失效、回源与限流策略**，尤其是首页流、通知、搜索建议、消息未读数。
4. 为支付与提现补上 **状态机、审计日志、Webhook 验签、人工审核与风控留痕**，避免现有占位实现直接进入生产。
5. 在真正进入大规模业务模块扩展前，先补齐 **监控、日志、压测、错误追踪、备份恢复** 等运维能力。

## References

[1]: https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections/pgbouncer "Configure Prisma Client with PgBouncer | Prisma Documentation"
[2]: https://docs.stripe.com/webhooks "Receive Stripe events in your webhook endpoint | Stripe Documentation"

### 3. PgBouncer 容器化部署要点

结合 Bitnami 的 PgBouncer 容器文档，若项目在 `docker-compose.yml` 中正式引入连接池服务，可直接通过环境变量配置其后端数据库连接与池化参数，例如 `POSTGRESQL_HOST`、`POSTGRESQL_PORT`、`POSTGRESQL_USERNAME`、`POSTGRESQL_PASSWORD`、`PGBOUNCER_DATABASE`、`PGBOUNCER_PORT` 以及 `PGBOUNCER_AUTH_TYPE` 等。[3]

这意味着本项目在 A2 模块中可以采用**显式容器化 PgBouncer 服务**，而不是把池化假设仅停留在文档层。更重要的是，Bitnami 镜像已暴露标准化环境变量，便于和现有 `.env.example`、`docker-compose.yml` 以及真实部署环境统一治理。[3]

[3]: https://github.com/bitnami/containers/blob/main/bitnami/pgbouncer/README.md "Bitnami Secure Image for PgBouncer | Bitnami Containers README"
