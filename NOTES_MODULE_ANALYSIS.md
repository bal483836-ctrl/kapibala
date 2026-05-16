# 笔记模块深度分析

## 整体架构

项目名称：kapibala 社区平台
技术栈：
- 前端：Vue 3 + TypeScript + Vite
- 后端：Fastify + Prisma + PostgreSQL + Redis + BullMQ
- AI 集成：DeepSeek / Kimi / OpenAI（多模型路由）

## 数据模型（Prisma Schema）

### Note
- id, ownerId, title, contentMarkdown, tags[], isPublic, pinned
- folderId (可选，关联 NoteFolder)
- orderIndex, wordCount
- createdAt, updatedAt
- 关联：folder, attachments[], publishLinks[], revisions[]

### NoteFolder
- id, ownerId, name, parentId (自引用实现多级目录)
- orderIndex, createdAt, updatedAt

### NoteAttachment
- id, ownerId, noteId, uploadId, kind (file/image/cover/reference)
- orderIndex, createdAt
- 复合唯一键：noteId + uploadId

### NoteRevision（版本历史）
- id, noteId, ownerId, title, contentMarkdown, tags[], wordCount
- reason (manual/autosave/ai-inline/ai-ghost/restore)
- diffSize, createdAt

### NotePublishLink（笔记发布到帖子的关联）
- id, ownerId, noteId, postId, channel, status
- 关联：note, post

### SearchProjection（搜索投影表）
- sourceType + sourceId 复合唯一键
- ownerId, title, excerpt, tags[], visibility
- payload (JSON: folder/attachmentCount/pinned/wordCount/publish)
- searchVector (PostgreSQL 全文搜索向量)

## 后端 API 路由 (note.ts)

| 端点 | 方法 | 功能 |
|------|------|------|
| /note-folders | GET | 获取用户所有文件夹 |
| /note-folders | POST | 创建文件夹 |
| /note-folders/:id | PUT | 更新文件夹 |
| /note-folders/reorder | POST | 文件夹拖拽排序 |
| /note-folders/:id | DELETE | 删除文件夹（笔记归入上级） |
| /notes | GET | 获取用户所有笔记（含folder/attachments） |
| /notes/:id | GET | 获取单篇笔记详情 |
| /notes | POST | 创建笔记 |
| /notes/:id | PUT | 更新笔记（含乐观并发控制+版本快照） |
| /notes/reorder | POST | 笔记拖拽排序 |
| /notes/:id/publish | POST | 发布笔记为帖子 |
| /notes/:id/attachments | POST | 添加附件 |
| /notes/:id/attachments/:aid | DELETE | 删除附件 |
| /notes/:id/revisions | GET | 获取版本历史列表 |
| /notes/:id/revisions/:revId | GET | 获取某版本详情 |
| /notes/:id/revisions/:revId/restore | POST | 恢复到某版本 |
| /notes/:id | DELETE | 删除笔记 |

### 关键后端机制

1. **乐观并发控制**：客户端传 `expectedUpdatedAt`，服务端对比（500ms 容差），冲突返回 409
2. **版本快照策略**：
   - 最小差异阈值：32 字符
   - 最小间隔：60 秒（autosave 场景）
   - 每笔记最多保留 50 个版本
3. **事件发布**：所有 CRUD 操作后 `publishNoteEvent()` 到 Redis Pub/Sub
4. **社区埋点**：`publishTrackEvent()` fire-and-forget

## 事件消费系统

### 启动模式
- **BullMQ 模式**：`ENABLE_NOTE_SIDE_EFFECT_QUEUE + ENABLE_EMBEDDED_QUEUE_WORKER`
- **进程内模式**：`ENABLE_IN_PROCESS_NOTE_CONSUMERS`（默认开启）

### 三个消费者
1. **note-notification-consumer**：发布笔记时通知粉丝
2. **note-audit-consumer**：审计日志
3. **note-search-projection-consumer**：维护 SearchProjection 表，使笔记可被搜索

### 搜索投影消费者关键逻辑
- Redis SET NX EX 去重（TTL=300s）
- 加载 note + folder + attachments + publishLinks
- 构建 excerpt（180字）、payload JSON
- Upsert 到 SearchProjection 表
- 只有 visibility='PUBLIC' 的笔记才能被搜索到

## 前端 NotesView.vue（5045行）

### 整体布局
- 左侧：文件树（NotesFolderTreeNode 递归组件）
- 中间：编辑器（支持三种模式）
  - Rich single mode（类 Typora 块编辑器）
  - Source single mode（纯文本 textarea）
  - Dual mode（左源码右预览）
- 右侧：AI 助手面板
- 浮层：Inline AI Popup（Alt+I 唤出）

### 编辑器核心功能
1. **Block Editor**：将 Markdown 按段落分块，聚焦时切换为 contenteditable 源码编辑，失焦时渲染为 HTML
2. **自动保存**：watch title/content，900ms 防抖后调用 `NoteApi.update()`
3. **Ghost Text**：1200ms 无操作后流式请求 AI 续写（最多 20 字），Tab 接受
4. **Inline AI**：Alt+I 打开浮层，支持选中模式和非选中模式
   - 选中模式：对选中文本进行改写/翻译/解释
   - 非选中模式：在光标处插入 AI 生成内容
   - 流式预览：实时在编辑器中显示 AI 输出
   - 支持上传参考文件
5. **AI Chat Panel**：右侧面板，可引用当前文件上下文
6. **图片粘贴/拖拽上传**：自动插入 Markdown 图片语法
7. **TOC 目录**：从 Markdown 标题自动生成
8. **拖拽排序**：文件夹和笔记支持树内拖拽

### AI 能力层 (useDeepSeekAi.ts)
- `aiGhostStream()`：Ghost Text 流式续写
- `aiInlineStream()`：Inline AI 流式编辑
- `aiChatStream()`：右侧面板流式对话
- 模型选择：deepseek-v3, deepseek-reasoner, kimi 等
- 后端 fallback：可选浏览器直连 DeepSeek

## 当前架构特点与潜在优化方向

### 优势
- 完整的版本历史和冲突检测
- 事件驱动的松耦合副作用系统
- 多模式编辑器（rich/source/dual）
- AI 深度集成（ghost/inline/chat）

### 潜在问题
- NotesView.vue 单文件 5045 行，过于庞大
- 前端 AI 状态管理复杂度高
- Block editor 的 DOM 操作与 Vue 响应式混合
- 搜索投影仅在事件触发时更新，无补偿机制
- reorder 事务中逐条 update 可能有性能问题
