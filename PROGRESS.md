# kapibala 商业级 Vue 项目 — 开发进度报告

> 分支：`feature/vue-commercial-rebuild`
> 最后更新：2026-04-14

---

## 一、项目概览

kapibala 是一个面向 AI 研究者和开发者的知识社区平台，包含：社区广场（模型/数据集/Skill/MCP/服务市场）、笔记编辑器（.kap 格式 + WebGPU AI）、视频专区、AI 工具导航、学习路径（知识树）、个人中心（钱包/API Key 管理）等核心模块。

**技术栈：**
- 前端：Vue 3 + TypeScript + Vite + Pinia + Vue Router + TailwindCSS
- 后端：Fastify + Prisma ORM + PostgreSQL + Redis + BullMQ
- AI：DeepSeek API（流式输出）+ WebGPU（笔记端侧推理）
- 实时：WebSocket（消息/通知）

---

## 二、已完成模块

### 前端（9207 行）

| 视图文件 | 行数 | 状态 | 说明 |
|---------|------|------|------|
| NotesView.vue | 1387 | ✅ 完成 | Tiptap 编辑器 + AI 助手面板 + .kap 格式 + WebGPU 占位 |
| LearnView.vue | 664 | ✅ 完成 | SVG 知识树 + 聊天式学习 + AI 助手面板 |
| ProfileView.vue | 661 | ✅ 完成 | 个人主页 + 钱包 + API Key 管理 + 收藏/历史/关注 |
| AuthorView.vue | 661 | ✅ 完成 | 作者主页 + 帖子/视频/资源/专栏 tab |
| VideoView.vue | 632 | ✅ 完成 | 视频列表 + 播放页 + 热榜 + 分类筛选 |
| ToolsView.vue | 581 | ✅ 完成 | 工具卡片 + 详情弹窗 + 分类筛选 + 收藏 |
| SpaceView.vue | 362 | ✅ 完成 | 个人中心仪表盘 + Token 图表 + 待办事项 |
| PlazaView.vue | 350 | ✅ 完成 | 模型/数据集/Skill/MCP/服务市场五个 tab |
| HomeView.vue | 155 | ✅ 完成 | 推荐信息流 + 热榜 + 标签云 |
| PostDetailView.vue | 136 | ✅ 完成 | 帖子详情 + 目录导航 + 评论 |

### 全局组件

| 组件 | 状态 | 说明 |
|------|------|------|
| NavBar.vue | ✅ 完成 | 顶部导航 + 搜索覆盖层 + 发布菜单 |
| LoginModal.vue | ✅ 完成 | 手机号/邮箱登录 + 注册 + 第三方登录 |
| PublishModal.vue | ✅ 完成 | 文章/视频/资源/专栏/服务/附件六种发布类型 |
| DetailRouter.vue | ✅ 完成 | 模型/数据集/Skill/MCP/服务/工具/视频详情弹窗 |
| NotificationPanel.vue | ✅ 完成 | 通知/私信面板 |
| MessageDrawer.vue | ✅ 完成 | 消息抽屉 |
| SearchOverlay.vue | ✅ 完成 | 全局搜索覆盖层 |

### 状态管理（Pinia Stores）

| Store | 说明 |
|-------|------|
| auth.ts | 用户认证状态 + JWT 管理 |
| ui.ts | UI 状态（弹窗/抽屉/通知） |
| notes.ts | 笔记文档树状态 |
| feed.ts | 信息流状态 |
| learn.ts | 学习路径状态 |

---

### 后端（4655 行 + 817 行 Schema）

| 路由文件 | 行数 | 说明 |
|---------|------|------|
| note.ts | 548 | 笔记 CRUD + 文档树 + 协作 |
| resources.ts | 545 | 模型/数据集/Skill/MCP/视频 CRUD + 点赞/收藏/下载 |
| wallet.ts | 319 | 钱包余额/充值/提现 + API Key 管理 + 交易记录 |
| post.ts | 310 | 帖子 CRUD + 评论 + 点赞 |
| inbox.ts | 308 | 消息/通知 + WebSocket 实时推送 |
| services.ts | 257 | 服务市场 CRUD + 订单管理 |
| auth.ts | 147 | 注册/登录/JWT/刷新 Token |
| ws.ts | 137 | WebSocket 连接管理 |
| search.ts | 134 | 全局搜索（帖子/模型/用户/工具） |
| learn.ts | 113 | 学习路径 + 知识树 + 进度 |
| ai.ts | 101 | DeepSeek API 中转（流式输出） |
| notification.ts | 85 | 通知 CRUD |
| user.ts | 73 | 用户信息 CRUD |
| upload.ts | 50 | 文件上传（S3 预签名 URL） |

### 数据库 Schema（817 行，22 个模型）

User, Post, Comment, Note, NoteDoc, Model, Dataset, SkillPkg, McpServer, AiTool, Video, Wallet, Transaction, ApiKey, AiUsage, LearnPath, LearnNode, LearnProgress, Service, ServiceOrder, Column, ColumnSubscription

---

## 三、待完成事项

### 高优先级

- [ ] **SettingsView.vue**：账号设置页面（目前仅 7 行占位）
- [ ] **PostDetailView.vue**：完善评论区交互（目前 136 行，需要扩充）
- [ ] **管理后台**：PRD 中要求的内容审核/用户管理/数据统计后台
- [ ] **支付集成**：接入微信支付/支付宝（目前为占位逻辑）
- [ ] **短信验证码**：接入阿里云/腾讯云短信（目前开发环境固定 123456）
- [ ] **视频 CDN**：接入阿里云 VOD（目前为本地上传占位）
- [ ] **OAuth 登录**：微信/QQ/Google/GitHub 第三方登录（目前为占位按钮）

### 中优先级

- [ ] **WebGPU AI**：笔记端侧推理（目前为 DeepSeek API 占位）
- [ ] **Docker 部署配置**：docker-compose.yml + Nginx 配置
- [ ] **CI/CD**：GitHub Actions 自动部署流水线
- [ ] **单元测试**：Vitest 前端测试 + Jest 后端测试

### 低优先级

- [ ] **PWA 支持**：离线缓存
- [ ] **国际化**：i18n 多语言支持
- [ ] **性能优化**：虚拟滚动、图片懒加载

---

## 四、需要您提供的配置

| 配置项 | 说明 | 当前状态 |
|--------|------|----------|
| 数据库连接串 | PostgreSQL URL | 占位（需替换 .env） |
| Redis 连接串 | Redis URL | 占位（需替换 .env） |
| JWT Secret | 签名密钥 | 占位（需替换 .env） |
| 微信支付 | AppID + Secret + MCH ID | 占位 |
| 支付宝 | AppID + 私钥 | 占位 |
| 阿里云短信 | AccessKey + Secret | 占位（开发环境固定 123456） |
| 阿里云 VOD | AccessKey + Secret | 占位 |
| S3/OSS | Bucket + 密钥 | 占位 |
| DeepSeek API | ✅ 已配置 | sk-09ef79d36011445ca0116cdfe04988b1 |

---

## 五、本地开发启动

```bash
# 前端
cd frontend
npm install
npm run dev  # http://localhost:5173

# 后端
cd backend
npm install
cp .env.example .env  # 填写数据库等配置
npx prisma generate
npx prisma db push
npm run dev  # http://localhost:4000
```

---

## 六、Git 提交历史

```
4d8d44b  feat: fix vite allowedHosts + complete resources routes
049f26e  feat: complete all frontend views + backend services route
0ff366c  feat: formalize inbox and dm realtime domain
03c781d  feat: add async side-effect worker foundation
5be5ceb  feat: optimize hot read paths for scalable foundation
3a085bd  feat: add pooled database connection governance
4ef8bba  feat: harden environment governance for scalable foundation
64f0f14  feat: persist note ordering and unify global inbox interactions
5206b4f  feat: upgrade notes domain and ai workflow foundation
7a9a0b4  Add commercial-grade Vue 3 frontend + Fastify backend
```
