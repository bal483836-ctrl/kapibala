# Kapibala 社区学习树（Learning Tree）架构与实现分析报告

## 1. 概述

Kapibala 是一个面向 1000+ 并发的 AI 学习型社区项目。其核心功能之一是“学习树（Learning Tree）”，它通过生成式 AI 帮助用户规划、跟踪并动态调整学习路径。本报告基于对项目源码的深入分析，详细梳理了学习树的数据模型、后端路由实现以及前端视图层的交互逻辑。

## 2. 核心数据模型设计

学习树的数据持久化基于 Prisma ORM 实现，主要包含以下几个核心模型，这些模型共同构成了一个支持多层级、测验验证以及间隔重复（Spaced Repetition）的学习追踪系统。

### 2.1 学习路线与节点

- **LearnTrack**：代表一条完整的学习路径。包含 `title`、`description`、`color`、`orderIndex` 等基本信息，并记录了用户的原始输入 `originalPrompt`，用于后续的多轮对话和复盘。
- **LearnNode**：代表学习路径中的一个具体节点。通过 `trackId` 关联到 `LearnTrack`，并通过 `parentId` 支持树状结构（支持主线节点和支线节点）。节点包含 `title`、`description`、`kind`（如 concept, lesson, project, quiz 等）、`level` 等字段。

### 2.2 进度与间隔重复（SRS）

- **LearnProgress**：记录用户在特定节点上的学习进度。它不仅包含 `done` 状态，还集成了 SM-2 间隔重复算法所需的字段，包括 `easeFactor`（默认 2.5）、`intervalDays`、`repetitions`、`nextReviewAt` 和 `lastQuizScore`。这种设计使得学习不仅是一次性的完成，还支持科学的复习机制。

### 2.3 测验与评估

- **LearnNodeQuiz**：每个节点可以关联一个测验。包含生成的 JSON 格式问题列表（`questions`）、及格分数（`passScore`）以及生成方式（`generatedBy`，通常为 AI）。
- **LearnQuizAttempt**：记录用户的测验尝试。包含用户选择的答案、得分（`score`）、是否通过（`passed`）以及耗时等。只有通过测验，用户才能将节点标记为完成并触发间隔重复状态的更新。

## 3. 后端 API 与 AI 集成逻辑

后端基于 Fastify 框架实现，主要路由位于 `backend/src/routes/learn.ts` 中。该模块深度集成了 AI 能力，用于动态生成学习路径、支线和节点内容。

### 3.1 路径规划与对话生成

- **生成路径草案 (`/learn/tracks/propose`)**：
  支持通过多轮对话生成学习路径草案。系统根据用户的输入和历史对话，调用 AI 模型生成包含 5 到 8 个主线节点的 JSON 格式草案，并在必要时向用户追问细节。
- **流式生成 (`/learn/tracks/propose/stream`)**：
  使用 SSE（Server-Sent Events）实现流式输出。AI 的自然语言回复会逐字推送给前端，增强交互体验，最后推送完整的 JSON 格式规划草案。
- **确认路径 (`/learn/tracks/confirm`)**：
  用户确认草案后，系统将草案数据写入数据库，创建对应的 `LearnTrack` 和 `LearnNode` 记录。

### 3.2 节点内容与支线扩展

- **生成节点内容 (`/learn/nodes/:id/content`)**：
  同样采用 SSE 流式输出，根据节点信息和对话摘要，AI 动态生成结构化的学习内容（包括副标题、段落、重点、建议步骤和注意事项）。
- **生成支线 (`/learn/nodes/:id/branches`)**：
  用户可以在学习过程中请求生成支线节点。系统调用 AI 根据当前主线节点生成 2 到 3 个支线节点（如实践任务或深入阅读），并持久化到数据库中。

### 3.3 测验与进度管理

- **生成测验 (`/learn/nodes/:id/quiz/generate`)**：
  AI 根据节点内容生成包含 4 道单选题的测验，难度递进（概念、原理、实战、边界）。
- **提交测验 (`/learn/nodes/:id/quiz/attempt`)**：
  用户提交答案后，系统计算得分。如果通过，系统会根据 SM-2 算法更新 `LearnProgress` 中的间隔重复状态（计算新的 `easeFactor`、`intervalDays` 和 `nextReviewAt`）。
- **完成节点 (`/learn/nodes/:id/complete`)**：
  节点完成存在门槛（Quiz gating）。如果节点有测验，用户必须先有一次通过的尝试记录，才能将节点标记为完成并获得积分奖励。

## 4. 前端视图与交互设计

前端基于 Vue 3 + Vite 实现，主要逻辑集中在 `frontend/src/views/LearnView.vue`。

### 4.1 视图模式与布局

页面支持三种视图模式的平滑切换：
- **`chat` 模式**：用于与 AI 助手对话，规划和调整学习路径草案。
- **`tree` 模式**：展示学习树的 SVG 拓扑图。
- **`study` 模式**：进入具体节点的学习详情页。

页面布局分为左侧导航栏（当前目标、路径卡片、迷你树状图、继续学习列表）、中间主画布（对话框、SVG 树或学习内容）和右侧 AI 助手面板。

### 4.2 树状图渲染算法

SVG 树状图的渲染逻辑非常精细：
- **节点状态计算**：`classifyStatus` 函数根据节点是否完成以及在主线中的位置，将节点分类为 `done`、`active`、`next`、`locked` 或 `branch`。
- **坐标计算**：`buildDisplayNodes` 函数负责计算每个节点的坐标。主线节点垂直排列，支线节点根据索引交替分布在主线节点的左右两侧，形成美观的树状拓扑。
- **连线绘制**：`edgePath` 函数使用三次贝塞尔曲线（Cubic Bezier Curve）绘制节点之间的连线，确保视觉上的平滑过渡。

### 4.3 状态管理与缓存

- 使用本地状态（如 `tracks`、`displayNodes`）管理学习树数据，并结合 Pinia store（如 `uiStore`、`authStore`）处理全局状态。
- **内容缓存**：`nodeContentCache` 用于缓存已生成的节点学习内容，避免重复调用 AI 接口，提升响应速度并节省配额。
- **降级策略**：代码中内置了 `fallbackTrack` 和 `presetDocs`。当网络异常或 AI 服务不可用时，系统会提供默认的 Transformer 学习路径和预置的学习内容，确保用户体验不中断。

## 5. 总结

Kapibala 的学习树模块是一个高度智能化的学习管理系统。它巧妙地将大语言模型的内容生成能力与传统的间隔重复算法（SM-2）结合，实现了从目标规划、内容生成、效果评估到长期复习的完整闭环。前后端通过流式接口和结构化的 JSON 契约紧密配合，同时在前端实现了复杂的 SVG 拓扑渲染和优雅的交互体验，展现了极高的工程质量和产品完成度。
