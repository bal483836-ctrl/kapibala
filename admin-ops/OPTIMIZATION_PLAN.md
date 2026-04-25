# Admin-Ops 优化方案 & 社区埋点策略

## 一、后台管理优化方案

### 1.1 移除数据统计模块
- 从 `ADMIN_NAV` 中移除 `ops.stats` 条目
- 从 `Home.tsx` 中移除 `OpsStats` 组件及其路由
- 从 `admin-api.ts` 中清理不再需要的统计专用调用（`getOverviewExtended` 仅保留 Dashboard 使用）

### 1.2 原版设计优化（保留并强化）
- **仪表盘概览**：保留折线图，优化待处理事项的可点击跳转，增加"快速操作"入口
- **公告管理**：优化编辑器体验，增加公告状态筛选，完善定时发布 UI
- **用户反馈**：增加反馈分类筛选（举报/建议/Bug），增加批量处理操作
- **内容审核**：优化分屏布局，增加快捷键操作提示，增加审核统计小徽章
- **用户管理（系统异常）**：增加搜索框，增加批量冻结/解冻功能
- **操作日志**：增加按操作类型/操作者筛选，增加导出功能入口

### 1.3 新增：社区埋点管理模块
在运营管理分组下新增 `ops.tracking` 页面，替代原 `ops.stats`，提供：
- 埋点事件总览（按事件类型分组统计）
- 近期高频事件实时流
- 埋点规则配置（哪些事件需要采集、采集级别）
- 事件明细查询（支持按用户/事件类型/时间过滤）

---

## 二、社区功能埋点策略

### 2.1 埋点事件分类

| 分类 | 事件名 | 触发时机 | 关键字段 |
|------|--------|----------|----------|
| 内容创作 | `content.post.created` | 用户发布帖子 | userId, postId, category, tags, wordCount |
| 内容创作 | `content.note.created` | 用户创建笔记 | userId, noteId, visibility, wordCount |
| 内容创作 | `content.note.published` | 笔记转为公开 | userId, noteId, postId |
| 内容互动 | `community.post.liked` | 点赞帖子 | userId, postId, authorId |
| 内容互动 | `community.post.commented` | 评论帖子 | userId, postId, commentLen |
| 内容互动 | `community.post.shared` | 分享帖子 | userId, postId, channel |
| 内容互动 | `community.post.viewed` | 浏览帖子（去重） | userId, postId, duration |
| 资源行为 | `resource.downloaded` | 下载资源 | userId, resourceId, resourceType |
| 资源行为 | `resource.purchased` | 购买资源 | userId, resourceId, amount |
| 社交关系 | `social.followed` | 关注用户 | userId, targetUserId |
| 社交关系 | `social.unfollowed` | 取消关注 | userId, targetUserId |
| 搜索行为 | `search.queried` | 执行搜索 | userId, keyword, resultCount, category |
| 搜索行为 | `search.result.clicked` | 点击搜索结果 | userId, keyword, targetId, rank |
| AI 使用 | `ai.chat.started` | 发起 AI 对话 | userId, modelId, source |
| AI 使用 | `ai.generation.completed` | AI 生成完成 | userId, modelId, tokensUsed, latencyMs |
| 用户生命周期 | `user.registered` | 用户注册 | userId, source, inviteCode |
| 用户生命周期 | `user.login` | 用户登录 | userId, method, device |
| 用户生命周期 | `user.profile.updated` | 更新资料 | userId, fields |
| 举报/风控 | `moderation.report.submitted` | 提交举报 | userId, targetType, targetId, reason |
| 举报/风控 | `moderation.content.removed` | 内容被下架 | adminId, targetType, targetId, reason |

### 2.2 埋点数据模型（后端）

```typescript
// 社区埋点事件通用结构
interface CommunityTrackEvent {
  id: string           // UUID
  eventName: string    // 事件名，如 community.post.liked
  category: string     // 分类：content / social / resource / ai / user / moderation
  userId: string | null  // 触发用户（匿名为 null）
  sessionId: string    // 会话标识
  properties: Record<string, unknown>  // 事件特有属性
  context: {
    ip?: string
    userAgent?: string
    platform: 'web' | 'mobile' | 'api'
    page?: string      // 来源页面路径
    referrer?: string
  }
  createdAt: Date
}
```

### 2.3 后端实现方案

**采集层**：
- 新增 `/api/track` 端点，接受批量事件上报（最多 50 条/次）
- 支持匿名事件（无需 token，但需要 sessionId）
- 事件写入 Redis Stream（`kpbl:track-events`），异步消费入库

**存储层**：
- 新增 `TrackEvent` Prisma 模型，按月分表（`track_events_2025_01`）
- 高频事件（浏览、搜索）仅保留 30 天，低频事件（购买、注册）永久保留

**消费层**：
- Worker 从 Redis Stream 批量读取，写入 PostgreSQL
- 同时更新 Redis 计数器（用于实时统计展示）

### 2.4 前端 SDK 设计（轻量）

```typescript
// 埋点 SDK 核心接口
class KpblTracker {
  track(eventName: string, properties?: Record<string, unknown>): void
  page(pageName: string, properties?: Record<string, unknown>): void
  identify(userId: string, traits?: Record<string, unknown>): void
  flush(): Promise<void>  // 手动上报缓冲区
}

// 使用示例
tracker.track('community.post.liked', { postId: 'xxx', authorId: 'yyy' })
```

### 2.5 管理后台埋点视图

**ops.tracking 页面包含**：
1. **事件总览卡片**：今日总事件数、活跃用户数、最高频事件、异常事件数
2. **事件分类统计**：按 category 分组的柱状图（SVG）
3. **实时事件流**：最近 50 条事件的滚动列表（可暂停）
4. **埋点规则配置**：开关控制哪些事件需要采集、设置采样率
5. **事件明细查询**：按时间/用户/事件名筛选，支持导出 CSV

---

## 三、实施优先级

1. **P0**：移除 `ops.stats`，新增 `ops.tracking` 导航入口
2. **P0**：后端新增 `/api/track` 端点 + Redis Stream 消费
3. **P1**：前端埋点 SDK 集成到社区关键路径
4. **P1**：管理后台 `ops.tracking` 页面实现
5. **P2**：仪表盘优化、用户管理搜索、日志筛选
