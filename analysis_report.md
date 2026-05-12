# bal483836-ctrl/h 项目分析报告

## 1. 项目整体架构

该项目是一个全栈应用，包含前端、后端以及一个独立的管理后台原型。
- **前端 (frontend)**: 基于 Vue 3 + Vite 构建，使用 TypeScript。
- **后端 (backend)**: 基于 Fastify + Prisma + PostgreSQL + Redis 构建，使用 TypeScript。
- **管理后台 (kapibala-control-center)**: 基于 React + Vite 构建的独立前端项目。

## 2. 虚假/Mock 代码分析

在深入分析代码后，发现项目中存在大量用于演示、占位或尚未实现真实业务逻辑的 Mock 代码。

### 2.1 前端 Mock 数据

前端在多个视图和组件中使用了硬编码的 Mock 数据，而不是通过真实 API 获取：

- **PlazaView (广场视图)**: 
  - 包含 `fallbackModels`, `fallbackDatasets`, `fallbackSkills`, `fallbackMcps`, `fallbackServices` 等硬编码数据。
  - 当 API 请求失败时，会降级使用这些 fallback 数据。
- **DetailRouter (详情弹窗)**:
  - 包含完整的 `mockData` 对象，涵盖了 model, dataset, skill, mcp, svc, tool, video 等各种类型的详细数据。
  - 评论功能 (`addComment`) 仅在本地状态中添加，没有调用后端 API 保存。
- **LearnView (学习视图)**:
  - 包含硬编码的 `fallbackTrack` 数据，用于展示学习路径。
- **ToolsView (工具视图)**:
  - `buildArticles` 和 `buildVideos` 函数返回硬编码的工具相关文章和视频数据。
- **PlazaDetailView (服务详情视图)**:
  - 聊天功能 (`sendChat`) 是纯前端模拟的，发送消息后通过 `setTimeout` 延迟 200ms 自动回复一条固定的消息。

### 2.2 后端 Mock/占位实现

后端也存在多处未接入真实第三方服务或仅为占位的实现：

- **AI 服务 (services/ai.ts)**:
  - 实现了 `MockProvider`，当没有配置真实的 AI API Key 时，会返回固定的占位回复（如：“（模拟回复）这是一个占位续写结果...”）。
- **短信/邮件服务 (services/sms.ts)**:
  - 验证码生成和验证仅使用 Redis 存储，发送逻辑为 `console.log` 打印，未接入真实的阿里云/腾讯云等短信服务商。
- **支付/充值 (routes/wallet.ts & routes/admin.ts)**:
  - 充值接口 `/wallet/topup` 创建订单后，返回一个假的支付链接 `https://pay.kapibala.example/...`，未接入真实的支付宝/微信/Stripe 支付网关。
  - 管理员接口支持 `mock` 渠道的测试充值。
- **Idea 运行环境 (services/idea-runtime.ts)**:
  - Docker 容器的构建、启动、停止、暂停、恢复等操作全部是占位实现（TODO 标记），仅打印日志并返回模拟的容器 ID 和 URL。

### 2.3 管理后台 (kapibala-control-center)

- **数据层 (lib/kapibala-data.ts)**:
  - 整个管理后台的数据完全基于本地 `localStorage`，初始状态 `initialState` 包含了大量硬编码的订单、反馈、公告、推荐等数据。
  - 没有任何真实的后端 API 调用（除了复用了前台的登录接口获取 token）。
- **静态原型 (kapibala-admin-secure.html)**:
  - 这是一个单文件 HTML 原型，内部包含了硬编码的 `ADMIN_STATE` 数据，用于展示静态的后台界面。

## 3. 废弃/未使用代码

- **WebGPU 实验性功能**:
  - `frontend/src/composables/useWebGPU.ts` 中包含了 `generateGhost` 和 `gpuSanityCheck` 函数，原本似乎打算在前端使用 WebGPU 运行小型模型进行文本补全（Ghost text）。
  - 但在实际的 `useDeepSeekAi.ts` 中，ghost 功能最终还是调用了后端的 API (`aiChatStream`)，WebGPU 相关的代码并未在核心业务流程中被使用。
- **独立的 HTML 原型**:
  - `kapibala-admin-secure.html` 和 `kapibala-fixe-learn-optimized (4).html` 似乎是早期的设计原型或静态页面，在当前基于 Vue/React 的工程化体系中已不再作为核心代码维护。

## 4. 总结

该项目目前处于一个**半成品/原型演示阶段**。虽然整体架构和数据库设计已经比较完善，但许多关键的外部依赖（如支付、短信、Docker 容器调度）和部分前端展示数据仍处于 Mock 状态。管理后台更是完全基于本地状态的纯前端演示。在将其投入生产环境前，需要将这些 TODO 和 Mock 替换为真实的业务逻辑和第三方服务接入。
