# bal483836-ctrl/h 项目分析报告：笔记模块与 AI 辅助生成机制

## 1. 项目概述

`bal483836-ctrl/h`（kapibala 社区）是一个商业级、前后端分离、面向 1000+ 并发的 AI 学习型社区项目。其核心功能之一是提供一个深度集成 AI 能力的笔记工作台。

项目架构：
- **前端**：Vue 3 + Vite + Pinia，实现了复杂的富文本/Markdown 编辑器。
- **后端**：Fastify + Prisma + PostgreSQL + Redis，提供了高并发的 API 服务、多模型 AI 路由、WebSocket 实时通信和 BullMQ 异步任务处理。

## 2. 笔记模块核心实现

笔记模块是该项目的核心业务之一，其设计兼顾了用户体验和数据一致性。

### 2.1 数据模型 (Prisma Schema)

笔记相关的数据模型设计非常完备，主要包括：
- **NoteFolder**：支持多级嵌套的文件夹结构（通过 `parentId` 自引用）。
- **Note**：笔记主体，包含 `title`、`contentMarkdown`、`tags`、`isPublic`、`pinned` 等字段。
- **NoteRevision**：版本历史记录，支持记录修改原因（如 `manual`、`autosave`、`ai-inline`、`ai-ghost` 等），并记录了差异大小（`diffSize`）。
- **NoteAttachment**：笔记附件关联表。
- **NotePublishLink**：笔记发布为社区帖子的关联记录。

### 2.2 后端机制

后端在 `src/routes/note.ts` 中实现了笔记的 CRUD 操作，其中有几个关键的工程实践：

1. **乐观并发控制 (Optimistic Concurrency Control)**：
   在更新笔记时，客户端可以传入 `expectedUpdatedAt`。服务端会比对当前数据库中的 `updatedAt`，如果差异超过 500ms，则返回 409 冲突错误，防止多端编辑时的数据覆盖。

2. **智能版本快照 (Snapshot Heuristics)**：
   系统不会对每一次微小的修改都创建版本。只有当内容差异超过 32 个字符（`REVISION_MIN_DIFF`），且距离上次自动保存超过 60 秒（`REVISION_MIN_INTERVAL_MS`）时，才会创建新的 `NoteRevision`。每篇笔记最多保留 50 个历史版本。

3. **事件驱动架构**：
   所有的笔记变更（创建、更新、删除、发布）都会通过 `publishNoteEvent` 发布事件到 Redis Pub/Sub 或 BullMQ 队列。
   消费者（如 `note-audit-consumer`、`note-search-projection-consumer`）异步处理这些事件，例如维护搜索投影表（SearchProjection），从而实现笔记的全文搜索，同时不阻塞主业务流程。

### 2.3 前端编辑器 (NotesView.vue)

前端的 `NotesView.vue` 是一个极其庞大（超过 5000 行）的单文件组件，集成了文件树、编辑器和 AI 助手。

- **多模式编辑**：支持 Rich single mode（类 Typora 的块级编辑）、Source single mode（纯文本 Markdown）和 Dual mode（左源码右预览）。
- **自动保存**：通过 `watch` 监听 `title` 和 `content` 的变化，使用 900ms 的防抖（debounce）触发 `autoSave` 函数调用后端 API。

## 3. AI 辅助生成机制

AI 能力深度嵌入在笔记的编辑流程中，主要分为三种场景：Ghost Text（幽灵续写）、Inline AI（内联编辑）和 Chat（对话助手）。

### 3.1 前端 AI 封装层 (useDeepSeekAi.ts)

前端通过 `useDeepSeekAi.ts` 统一管理 AI 调用。它主要封装了对后端 `/ai/chat/stream` 和 `/ai/ghost` 等接口的请求。

- **Prompt 组装**：前端负责收集极其丰富的上下文信息。例如在 `aiInlineStream` 中，会收集：
  - 笔记标题 (`noteTitle`)
  - 选中文本 (`selection`) 或光标位置 (`positionHint`)
  - 光标前后的文本 (`beforeCursor`, `afterCursor`)
  - 文章各级标题 (`articleHeadings`)
  - 历史对话 (`history`)
  - 用户上传的参考文件 (`uploadedFiles`)
- **流式处理**：使用 Server-Sent Events (SSE) 接收后端的流式响应，通过 `onDelta` 回调实时更新 UI。

### 3.2 后端 AI 路由与并发控制

后端的 AI 服务（`src/services/ai.ts` 等）设计了企业级的网关能力：

1. **多模型路由 (Model Routing)**：
   系统支持 DeepSeek、Kimi、OpenAI、Anthropic 等多家提供商。`resolveModelRoute` 函数会根据任务场景（`scene`）和任务复杂度（`inferTaskComplexity`）自动选择最合适的模型。例如，简单的续写（ghost）可能路由到低成本模型，而复杂的架构设计问题则路由到推理模型（如 deepseek-reasoner）。

2. **Key 池管理 (Key Pool)**：
   `ai-key-pool.ts` 实现了多 API Key 的轮询和健康检查。如果某个 Key 连续失败达到阈值，会被标记为不健康并进入冷却期，系统会自动切换到下一个可用的 Key。

3. **并发与速率限制**：
   - **全局并发控制** (`ai-concurrency.ts`)：限制全局和单个用户的最大并发请求数，超出时进入队列等待。
   - **速率限制** (`ai-rate-limit.ts`)：基于 Redis 实现按用户、按场景（chat/ghost/inline）的每日请求次数限制。

4. **计费与额度 (Metering)**：
   `ai-metering.ts` 负责估算 Token 消耗，并在调用完成后扣减用户的免费额度或钱包余额。

### 3.3 核心 AI 交互场景分析

#### 3.3.1 Ghost Text (幽灵续写)
- **触发机制**：用户在编辑器中停止输入 1200ms 后（防抖），前端 `runGhostStream` 函数被触发。
- **执行过程**：提取光标前 400 个字符作为 `prefix`，调用后端的 `/ai/ghost` 接口。
- **后端处理**：后端将其封装为严格的 Prompt（“只输出最多 20 个字的高质量续写...”），并路由到指定的轻量级模型。
- **UI 呈现**：前端将返回的文本以灰色（Ghost 样式）显示在光标后，用户按下 `Tab` 键即可采纳（`acceptGhost`）。

#### 3.3.2 Inline AI (内联编辑)
- **触发机制**：用户按下 `Alt+I` 或点击菜单唤出 Inline Popup。
- **执行过程**：用户输入指令（如“润色这段话”），前端 `submitInlineAi` 收集当前选区、上下文、标题等信息，调用 `aiInlineStream`。
- **UI 呈现**：前端在编辑器中实时预览 AI 生成的内容（`inlinePreviewText`）。如果是选中模式，会高亮原文本并展示替换效果。用户确认后，内容被正式插入到 Markdown 源码中。

## 4. 总结

`bal483836-ctrl/h` 项目的笔记模块展示了极高的工程成熟度。其 AI 辅助生成功能并非简单的 API 透传，而是构建了一个包含**前端富上下文感知**、**后端智能路由**、**高可用 Key 池**和**精细化并发控制**的完整 AI 网关体系。这种设计既保证了用户在编辑时的丝滑体验（如 Ghost Text 的无感触发），又确保了后端在面对高并发时的稳定性和成本可控性。
