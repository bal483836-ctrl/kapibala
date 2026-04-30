# kapibala 项目架构与数据流转分析报告

本文档对 `bal483836-ctrl/h` (kapibala) 项目的整体架构和核心数据流转逻辑进行了深度剖析。该项目是一个面向高并发的 AI 学习型社区，采用前后端分离架构。

## 一、 项目整体架构

kapibala 项目主要由前端、后端、基础设施和管理后台四个核心部分组成。前端部分基于 Vue 3、Vite 和 Pinia 构建，负责用户界面的展示与交互，其内部包含了丰富的状态管理模块（如 `auth`、`inbox`、`ui` store）以及完善的 WebSocket 实时通信机制。后端部分采用 Fastify 框架，结合 Prisma ORM、PostgreSQL 关系型数据库和 Redis 内存数据库，提供 RESTful API 和 WebSocket 服务。后端采用了模块化路由设计，涵盖了鉴权、内容发布、消息通知、AI 辅助、钱包支付、数据埋点等多个垂直领域。

基础设施层面包含 Docker Compose 编排文件，定义了完整的容器化部署方案。该方案不仅包含 PostgreSQL 主库和 PgBouncer 连接池，还集成了用于缓存、队列和发布订阅的 Redis，以及作为反向代理的 Nginx。这种架构设计天然支持 API 节点的水平扩展，能够从容应对高并发场景。此外，项目还包含一个独立的 Admin Ops 控制中心应用，用于平台的日常运营与管理。

## 二、 核心数据流转路径分析

### 1. 鉴权与会话数据流

鉴权数据流的起点是用户通过前端登录或注册页面发起的 HTTP 请求（例如访问 `/api/auth/login`）。后端接收到请求后，首先会进行凭证校验，这包括对密码进行 Argon2 哈希对比，或者验证短信/邮件验证码的有效性。校验通过后，后端会向 Prisma 的 `Session` 表写入一条新的会话记录，记录中包含用户的 `userId`、当前的 `userAgent`、`ip` 地址以及会话的过期时间 `expiresAt`。

在会话记录创建完成后，后端会生成两个 Token。一个是短效的 JWT `accessToken`，其中编码了用户 ID 和角色信息，直接在响应体中返回给前端。另一个是长效的 `refreshToken`，它通过 `Set-Cookie` 机制以 HttpOnly 的方式写入用户的浏览器。同时，后端还会触发一个异步的 `user.login` 或 `user.registered` 埋点事件。前端在接收到 `accessToken` 和用户信息后，会将其存入 Pinia 的 `auth` store，并持久化到浏览器的 `localStorage` 中。

当用户再次访问应用或刷新页面时，前端会在 `App.vue` 的 `onMounted` 生命周期钩子中调用 `auth.restoreSession()` 方法。该方法首先检查本地是否存在 `accessToken`，如果存在则尝试拉取最新的用户信息。如果本地 Token 已经失效或不存在，前端会自动利用存储在 Cookie 中的 `refreshToken` 调用 `/api/auth/refresh` 接口，静默换取新的 `accessToken`，从而实现无缝的会话恢复。

### 2. 笔记创作与发布数据流

笔记的创作与发布展示了一条典型的“前端交互 -> 数据持久化 -> 领域事件分发 -> 异步副作用执行”的数据流转路径。用户在前端的 `NotesView` 视图中进行 Markdown 格式的编辑，前端会根据用户的操作（如定时保存或手动点击）调用 `/api/notes/:id` (PUT) 接口将草稿保存到数据库。

当用户决定发布笔记时，前端会调用 `/api/notes/:id/publish` 接口。后端路由接收到请求后，首先从 `Note` 表中读取笔记的最新内容。随后，在一个 Prisma 数据库事务中执行一系列操作：首先，创建或更新对应的 `Post` 记录（即社区帖子表），将笔记内容正式公开化；其次，创建或更新 `NotePublishLink` 记录，在原始笔记和公开帖子之间建立关联关系；最后，将原始的 `Note` 记录标记为已公开状态（`isPublic: true`）。

数据持久化完成后，后端会调用 `publishNoteEvent()` 函数，将 `note.published` 领域事件分发出去。根据系统的部署配置，该事件可以直接通过 Redis Pub/Sub 进行轻量级广播，也可以推入 BullMQ 消息队列（`note-side-effects`）进行更可靠的异步处理。在异步副作用层面，通知消费者（`note-notification-consumer`）监听到发布事件后，会查询作者的粉丝列表，批量向 `Notification` 表写入通知记录，并通过 Redis 的 `kpbl:push` 频道触发 WebSocket 实时推送。同时，搜索投影消费者（`note-search-projection-consumer`）会提取笔记的摘要、标签等关键信息，更新到 `SearchProjection` 表中，以确保全局搜索接口能够检索到最新发布的笔记。最后，系统会调用 `publishTrackEvent` 记录 `content.note.published` 和 `content.post.created` 埋点事件。

### 3. 实时消息与私信数据流

kapibala 实现了一套基于 WebSocket 和 Redis Pub/Sub 的分布式实时通信系统，确保在多节点部署环境下消息的可靠送达。前端在成功登录并获取到 `accessToken` 后，会在 `App.vue` 中主动建立到后端 `/api/ws` 接口的 WebSocket 连接。后端 `routes/ws.ts` 模块在接收到连接请求时会验证 Token 的有效性，验证通过后，会将该 Socket 实例存入内存中的 `clients` Map 结构中，并按照 `userId` 进行分组管理。

当用户 A 尝试发送私信给用户 B 时，前端会调用 `/api/inbox/dm/threads/:peerId/messages` (POST) 接口。后端在接收到消息文本后，首先将其持久化到 Prisma 的 `DirectMessage` 表中。紧接着，后端会调用 `publishRealtimeEvent(userId, payload)` 函数进行实时广播。为了支持集群环境，该函数会优先尝试通过 Redis 的 `PUBLISH kpbl:push` 命令发送跨实例消息。

在跨节点中继环节，所有的 API 实例在启动时都已经订阅了 Redis 的 `kpbl:push` 频道。当任意一个实例收到来自 Redis 的消息广播时，它会检查消息目标 `userId` 是否存在于当前实例维护的 `clients` Map 中。如果目标用户正好连接在当前节点，该节点就会通过本地的 WebSocket 连接将消息实时推送给前端。前端 `App.vue` 监听到 WebSocket 消息后，会将其转发给 `inbox.applyRealtime(payload)` 进行处理。Pinia 的 `inbox` store 一旦识别到 `inbox.dm.message` 事件，就会触发一次强制的 `hydrate(true)` 操作，重新从后端拉取最新的未读消息数和会话列表，从而驱动 UI 的实时更新。

### 4. 社区埋点 (Tracking) 数据流

项目内置了一套类似 PostHog 的异步高吞吐量埋点收集系统，用于追踪用户的行为轨迹。在前端采集阶段（`lib/track.ts`），开发者在代码的各个关键交互点调用 `trackEvent(eventName, properties)` 方法。这些事件并不会立即发送，而是被推入一个本地的内存队列中。当队列中的事件达到 20 条，或者距离上次发送超过 3 秒时，前端会通过 `fetch POST /api/track` 接口将事件批量上报给后端。特别地，当页面即将卸载时，前端会切换使用 `navigator.sendBeacon` API 确保事件能够可靠发出。

后端接收到批量上报的事件后，会首先补充 IP 地址、UserAgent 等上下文信息。随后，系统会调用非阻塞的 `publishTrackEvent()` 函数（该函数内部设有 200ms 的超时熔断机制以保护主业务流程）。该函数会检查数据库中预设的采样规则（`TrackRule`），根据规则决定是否丢弃该事件。通过校验的事件会被序列化，并通过 `redis.xadd` 命令写入 Redis Stream（`kpbl:track:stream`），同时更新 Redis 中用于监控的实时小时计数器。

在异步消费与入库阶段（`services/community-events.ts`），后端服务在启动时会拉起一个专门的后台 Worker（`runWorkerLoop`）。该 Worker 使用 `XREADGROUP` 命令从 Redis Stream 中持续批量拉取事件数据。拉取到的事件会被批量写入 PostgreSQL 的 `TrackEvent` 表中。写入成功后，Worker 会向 Redis 发送 `XACK` 命令确认消费，从而保证事件不会丢失。此外，系统还设置了定时任务（`aggregateDailyMetrics`），每天凌晨自动将原始的 `TrackEvent` 数据按维度聚合到 `TrackDailyMetric` 表中，直接供管理后台的统计图表进行查询和展示。

### 5. 商业结算与钱包数据流

服务市场和打赏等功能涉及敏感的资金流转，项目为此采用了严谨的数据库事务和对账台账设计。以服务下单为例，当买家决定购买某项服务时，前端会调用 `/api/services/:id/order` 接口。后端首先会检查买家 `Wallet` 表中的可用余额（计算方式为 `cashCny` 减去 `frozenCny`）。在确认余额充足后，后端开启一个 Prisma 数据库事务：首先增加买家的 `frozenCny`（冻结资金），然后创建对应的 `ServiceOrder` 订单记录。同时，系统会调用 `createServiceOrderHoldLedger` 函数，向 `SettlementLedger` 表写入一条 `SERVICE_HOLD` 类型的台账记录，明确标记该笔资金已被冻结。最后，创建一个状态为 `PENDING` 的 `Transaction` (BUY) 交易记录。

当服务订单最终完成并进入结算阶段时（`services/service-settlement.ts`），系统会调用 `settleCompletedServiceOrder` 函数。该函数首先会根据预设比例（例如 10%）计算出平台应收的手续费以及卖家实际应得的金额。随后，在一个新的 Prisma 事务中执行资金划转：系统会同时扣减买家 `Wallet` 中对应的 `frozenCny` 和 `cashCny`，并将卖家应得金额增加到卖家 `Wallet` 的 `cashCny` 中。接着，买家之前创建的 `Transaction` 记录的状态会被更新为 `SUCCESS`，同时为卖家创建一条新的 `Transaction` (SELL) 记录。

为了保证资金流转的绝对清晰和可追溯，结算事务还会向 `SettlementLedger` 台账表批量写入三条关键记录：一条记录买家资金的释放与扣款（`SERVICE_RELEASE`），一条记录卖家资金的正式入账（`SERVICE_RELEASE`），最后一条记录平台手续费的扣除（`PLATFORM_FEE`）。在所有资金操作完成后，系统会重新计算并更新该服务的综合统计信息（如平均评分、总订单数等），完成整个商业闭环。

## 三、 总结

| 架构特性 | 实现机制 | 业务价值 |
| :--- | :--- | :--- |
| **读写分离与缓存** | 频繁读取的公共列表（如首页推荐、热门帖子）使用了 Redis 进行短 TTL 缓存（`hot-path.ts`）。 | 大幅降低了 PostgreSQL 数据库的查询压力，提升了高并发场景下的接口响应速度。 |
| **异步解耦** | 核心业务（如内容发布）与后续的副作用（如发送通知、更新搜索索引）通过领域事件和消息队列（Redis Stream / BullMQ）进行了彻底解耦。 | 保证了核心 API 的低延迟响应，同时增强了系统的容错能力和可扩展性。 |
| **实时性** | 构建了基于 Redis Pub/Sub 和 WebSocket 的跨节点广播机制。 | 确保了在多实例集群部署环境下，私信、通知等状态更新能够实时、准确地推送到客户端。 |
| **数据一致性** | 涉及钱包资金变动的操作严格包裹在关系型数据库事务中，并配合 `SettlementLedger` 台账表详细记录每一笔资金流向。 | 杜绝了并发扣款导致的资损风险，确保了所有财务账目的绝对准确和历史可追溯性。 |

kapibala 项目的数据流转设计充分考虑了高并发社区的实际需求，通过合理的架构分层、缓存策略和异步处理机制，在保证系统高性能和高可用性的同时，也兼顾了商业级应用对数据一致性和安全性的严苛要求。
