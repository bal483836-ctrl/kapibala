# 阶段性进展检查点（2026-04-14）

## 当前分支

`manus/commercial-vue-upgrade`

## 已完成的主线能力

### 1. AI 基础设施

- 后端已重构为**可插拔模型路由层**。
- 当前已接入 DeepSeek 进行真实联调。
- 已预留后续接入**自有路由模型**与**简单任务小模型**的扩展位。
- 前端 AI 接口与共享类型已同步更新。

### 2. 笔记域商业化改造

- 前端笔记页已重构为更贴近原型的编辑器结构，包含：
  - 左侧文件树
  - 中部编辑器
  - 右侧 AI 助手
  - 内联 AI 弹窗
  - 自动保存
  - 幽灵续写
  - 预览能力
- 笔记目录树已从写死的两层结构升级为**递归组件**。
- 目录树已支持：
  - 新建目录
  - 新建子目录
  - 重命名目录
  - 删除目录
  - 展开/收起
  - 搜索命中后打开指定笔记
- 笔记编辑器已接入真实后端能力：
  - 目录加载
  - 按目录新建笔记
  - 切换归档目录
  - 附件上传/绑定/移除
  - 发布到广场

### 3. 数据库与事件流

- Prisma Schema 已扩展：
  - `NoteFolder`
  - `NoteAttachment`
  - `NotePublishLink`
  - `AuditLog`
  - `SearchProjection`
- 已完成相关迁移与本地数据库验证。
- 笔记生命周期事件已统一发出。
- 已接入以下事件消费者：
  - 通知消费者
  - 审计消费者
  - 搜索投影消费者

### 4. 内容发布与搜索链路

- 已实现 **笔记 -> Post** 的真实发布链路。
- 已保存 `NotePublishLink` 以维护来源映射。
- 全局搜索已接入笔记投影结果。
- 搜索结果可直接打开目标笔记。
- 搜索展示已补充目录与发布状态上下文。

### 5. 工程与性能优化

- 后端全量 TypeScript 构建已恢复通过。
- 前端生产构建持续通过。
- 新增专用后端 `dev` 启动入口。
- markdown 渲染链路已做懒加载拆分。
- Vite manualChunks 已优化，markdown 相关能力已拆成更细颗粒度异步分包。

## 已完成验证

### 前端

- 多轮 `npm run build` 已通过。
- 目录树递归化、搜索联动、发布入口与 markdown 分包调整后，构建仍稳定。

### 后端

- `npm run build` 已通过。
- 真实脚本验证已通过：
  - 登录
  - 新建目录
  - 新建笔记
  - 绑定附件
  - 读取详情
  - 发布笔记生成 Post
  - 写入 `NotePublishLink`
  - 生成 follower 通知
  - 生成审计日志
  - 生成搜索投影

## 当前待继续推进

### 前端

- 目录树更细的商业交互：
  - 排序
  - 拖拽
  - 右键菜单
  - 批量管理
- 进一步逼近原型中的细粒度视觉与交互收口。

### 后端

- 继续扩展笔记事件消费者与统一监听体系。
- 逐步把更多业务模块接入统一审计与搜索投影。
- 为支付、提现、安全风控链路补统一留痕与安全校验基础能力。

### 测试与交付

- 补充阶段性脚本化测试整理。
- 形成更明确的提交边界与可回滚检查点。
- 继续推进后续模块的联调与集成测试。

## 新增进展（A1 / A2 高并发底座）

### A1 环境与配置治理

已完成运行时配置边界收敛：后端环境变量校验、Cookie 安全策略、对象存储开关、进程内消费者开关、Swagger 开关、以及 compose 中的显式运行契约均已统一治理，并已完成前后端构建验证。

### A2 数据库连接与持久化治理

已完成数据库连接分流改造：`backend/prisma/schema.prisma` 已将 Prisma datasource 升级为 `DATABASE_URL`（运行时连接）与 `DATABASE_DIRECT_URL`（迁移/管理直连）双通道；`docker-compose.yml` 已新增 `pgbouncer` 服务，并将 API 运行时数据库连接切换到 `pgbouncer:6432`，保留 `postgres:5432` 作为直连地址；`backend/.env.example` 已同步补充 PgBouncer 参数模板与部署说明。

本轮验证结果：`pnpm prisma:generate` 通过，`pnpm build` 通过；由于当前沙箱未提供 Docker CLI，无法执行 `docker compose config -q`，已改用 `scripts/validate_compose_yaml.py` 对 Compose 文件做结构校验并通过。

### A3 数据访问热点与索引/读写路径治理

已完成全局搜索与公共内容流热点治理：`/search` 已接入查询归一化、短查询拦截与 45 秒 Redis 缓存；`/posts` 匿名公共列表已接入 30 秒缓存，且显式排除登录态和 `following` 场景，避免个性化结果污染。与此同时，新增 `backend/src/lib/hot-path.ts` 统一管理搜索缓存键、帖子列表缓存键与缓存适用规则。

数据库层已补齐与真实热点路径对应的复合索引，覆盖 `Post` 公共流与作者统计、`LearnProgress` 用户完成态统计、`DirectMessage` 会话双向读取、`SearchProjection` 公共笔记搜索投影等场景，并已新增可部署 SQL migration。补充的验证工件 `backend/scripts/verify-hot-path-governance.mjs` 已通过执行。

本轮验证结果：`pnpm prisma:generate` 通过，`pnpm build` 通过，`node scripts/verify-hot-path-governance.mjs` 通过。

### A4 异步任务与削峰治理

已完成 Note 领域副作用的异步化基础设施建设：新增 BullMQ 队列边界，`publishNoteEvent` 现优先投递队列，通知、审计、搜索投影三个副作用已抽取为可复用处理函数，并支持由独立 Worker 进程消费。与此同时，后端配置 Schema、环境模板、Compose 部署拓扑与启动入口已同步支持 `ENABLE_NOTE_SIDE_EFFECT_QUEUE`、`ENABLE_EMBEDDED_QUEUE_WORKER` 及队列并发/重试参数，使开发环境可嵌入式运行，生产环境可拆分 API 与 Worker 独立扩展。

本轮验证结果：后端 `pnpm build` 通过。A4 之后，系统已具备“主请求处理”和“后台副作用处理”分离部署能力，可继续承接实时消息、支付回调、文件处理与 AI 异步任务的后续治理。

### A5 实时消息与通知分发治理（Inbox/DM 域补正）

已按用户确认的推荐方案完成收件箱域拆分：新增 `backend/src/routes/inbox.ts`，提供 Inbox Bootstrap、Summary、通知列表、私信线程列表、会话历史、发送私信、会话已读等基础接口；`backend/src/routes/ws.ts` 与 `backend/src/routes/notification.ts` 已调整为围绕收件箱增量事件和未读数同步进行实时分发，使 WebSocket 不再承担历史消息读取职责。前端方面，`frontend/src/stores/inbox.ts`、`frontend/src/components/global/MessageDrawer.vue`、`frontend/src/App.vue`、`frontend/src/api/endpoints.ts` 与 `frontend/src/types/index.ts` 已同步升级，正式以 Notification + DM 双域模型驱动消息抽屉、顶部未读角标、会话历史与实时更新。

本轮验证结果：前端 `pnpm build` 通过；后端 `pnpm build` 通过。
