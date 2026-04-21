# A2 数据库连接与持久化治理模块报告（2026-04-14）

## 模块目标

A2 的目标不是继续增加业务页面，而是先把系统的**数据库访问路径**从“应用、迁移、管理脚本混用一条连接”升级为适合商业部署的**运行时连接池 + 管理直连**双通道模式，为首阶段约 1000 人同时在线打数据库底座。

## 本次完成内容

| 项目 | 处理结果 | 作用 |
| --- | --- | --- |
| Prisma datasource | 在 `backend/prisma/schema.prisma` 中补充 `directUrl = env("DATABASE_DIRECT_URL")` | 让 Prisma 运行时连接与迁移/管理连接正式分离 |
| Prisma 运行时客户端 | 在 `backend/src/db/prisma.ts` 中明确 `DATABASE_URL` 用于运行时查询 | 固化运行时必须优先走连接池的约束 |
| Docker Compose 拓扑 | 在 `docker-compose.yml` 中新增 `pgbouncer` 服务 | 为部署拓扑补上真实连接池服务，而不是只停留在文档建议 |
| API 数据库连接 | 将 `api` 服务的 `DATABASE_URL` 切换到 `pgbouncer:6432`，保留 `DATABASE_DIRECT_URL` 指向 `postgres:5432` | 避免高并发场景下 API 直接耗尽 PostgreSQL 连接数 |
| 池化参数 | 显式配置 transaction mode、`MAX_CLIENT_CONN`、`DEFAULT_POOL_SIZE`、`RESERVE_POOL_SIZE`、`MAX_DB_CONNECTIONS` 等 | 让首阶段 1000 在线目标有明确的池化基础参数 |
| 环境模板 | 重写 `backend/.env.example` 的数据库部分，加入 PgBouncer 参数占位 | 让本地、预发、生产环境的连接治理边界一致且可维护 |
| 研究留档 | 将 PgBouncer 官方/容器化配置结论补充到 `docs/research/2026-04-14-concurrency-architecture-notes.md` | 为后续扩容与部署提供可追溯依据 |

## 处理逻辑说明

本次治理的核心原则是：**应用查询流量必须走池化通道，数据库管理流量必须保留直连通道**。这是因为 Prisma 在生产下与 PgBouncer 配合时，运行时查询应通过 transaction mode 的连接池缩减数据库后端连接占用，而迁移、管理、Studio、Seed 等操作则不能与应用流量共用同一条池化路径，否则会让数据库维护操作和在线请求彼此影响。[1]

在当前项目中，这一原则被具体落成了两条连接：`DATABASE_URL` 代表应用运行时连接，面向 API 副本、请求处理和热路径读写；`DATABASE_DIRECT_URL` 则保留给 Prisma CLI、迁移和管理脚本使用。这样后续即使把 API 扩到 4 个、8 个甚至更多副本，应用层也主要与 PgBouncer 建立客户端连接，而不是直接把 PostgreSQL 的真实后端连接数推到危险区间。

同时，我没有只停留在应用配置层，而是把这个约束继续下沉到了部署拓扑中。`docker-compose.yml` 新增了 `pgbouncer` 服务，并将 API 运行时连接切换到 `pgbouncer:6432`，从而让“连接池治理”从设计原则变成可实际部署的系统组成部分。这一点对后续扩展性很重要，因为后面引入 Worker、搜索投影、支付回调、通知异步处理等服务时，也可以复用同一套池化与直连分流机制。

## 推荐的当前默认参数

| 参数 | 当前值 | 设计意图 |
| --- | --- | --- |
| `PGBOUNCER_POOL_MODE` | `transaction` | 与 Prisma 官方建议保持一致，适合运行时请求池化 [1] |
| `PGBOUNCER_MAX_CLIENT_CONN` | `1200` | 为约 1000 并发在线用户预留客户端连接空间 |
| `PGBOUNCER_DEFAULT_POOL_SIZE` | `25` | 控制每个用户/库对后端连接上限，避免无上界放大 |
| `PGBOUNCER_MIN_POOL_SIZE` | `10` | 保持基础热连接，减少冷启动抖动 |
| `PGBOUNCER_RESERVE_POOL_SIZE` | `10` | 在请求高峰短时扩展可用连接 |
| `PGBOUNCER_MAX_DB_CONNECTIONS` | `120` | 把数据库真实连接数量约束在可控区间 |
| PostgreSQL `max_connections` | `400` | 保留数据库管理、维护与非池化连接余量 |

这些参数并不是最终极限值，而是第一阶段更偏保守、可观测、可迭代的初始配置。后续在 A8 压测阶段，需要结合真实请求模型进一步调优。

## 验证结果

| 验证项 | 结果 | 说明 |
| --- | --- | --- |
| `pnpm prisma:generate` | 通过 | 验证 Prisma schema 在引入 `directUrl` 后仍可正常生成客户端 |
| `pnpm build` | 通过 | 验证后端 TypeScript 构建未被 A2 改动破坏 |
| `python3.11 scripts/validate_compose_yaml.py` | 通过 | 验证 `docker-compose.yml` 至少在 YAML 结构上合法，且服务节点包含 `pgbouncer` |
| `docker compose config -q` | 未执行成功 | 当前沙箱未安装 Docker CLI，无法做真实 compose 解析；该限制已记录 |

## 风险与后续建议

A2 虽然已经把“连接池服务 + 运行时/管理分流”正式落地，但还没有完成所有数据库治理工作。下一步建议进入 **A3 数据访问热点与索引/读写路径治理**，重点梳理首页流、搜索、通知未读数、消息列表、钱包流水和学习进度这些高频路径的查询模式、缓存分层和索引命中情况。只有把这些热点路径一起治理好，PgBouncer 带来的连接收益才会真正转化为可感知的吞吐能力。

同时，当前 `docker-compose.yml` 已经具备首阶段部署拓扑雏形，但真正进入线上前，仍需在后续模块中补齐：数据库备份恢复、Redis 持久化策略、只读副本演进预案、慢查询观测、队列消费者拆分、以及支付/提现链路的审计与幂等设计。

## 相关文件

| 文件 | 说明 |
| --- | --- |
| `backend/prisma/schema.prisma` | Prisma datasource 新增 `directUrl` |
| `backend/src/db/prisma.ts` | 运行时 Prisma 连接策略说明 |
| `backend/.env.example` | 连接池与直连数据库变量模板 |
| `docker-compose.yml` | 新增 PgBouncer 与 API 连接切换 |
| `docs/research/2026-04-14-concurrency-architecture-notes.md` | 外部研究结论与容器化依据 |
| `scripts/validate_compose_yaml.py` | Docker CLI 不可用时的 YAML 结构校验脚本 |

## References

[1]: https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections/pgbouncer "Configure Prisma Client with PgBouncer | Prisma Documentation"
