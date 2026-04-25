# Kapibala 社区埋点规范 v2.0

> 参考 PostHog / Mixpanel / Amplitude / Snowplow / GA4 行业最佳实践，结合社区业务场景制定。

## 一、设计原则

### 1.1 命名规范（强制）

采用 **`object_action`**（动名词）格式，全部小写，使用下划线分隔，前置业务域分组。

```
<domain>.<object>.<action>
```

| 维度 | 规则 | 示例 |
|---|---|---|
| **业务域**（domain） | 8 类固定枚举，不可扩展 | `content` / `community` / `resource` / `social` / `search` / `ai` / `user` / `moderation` |
| **对象**（object） | 名词单数，描述被操作的实体 | `post` / `note` / `comment` / `model` / `dataset` |
| **动作**（action） | 过去时动词，描述已发生的行为 | `created` / `viewed` / `liked` / `shared` |
| **大小写** | 全部 `lower_snake_case` | ✅ `content.post.created`<br>❌ `Content.Post.Created` |
| **禁止动态拼接** | 事件名必须是固定字符串常量 | ❌ `post.${id}.viewed`<br>✅ `community.post.viewed` + 属性 `postId` |

### 1.2 属性规范

| 类型 | 规则 |
|---|---|
| 属性名 | `lower_camel_case`（与 TypeScript 一致），如 `postId` `authorId` `durationMs` |
| 数据类型 | 固定，不允许同名不同类型；时间戳使用 ISO 8601 字符串或 epoch ms |
| 必填字段 | `eventName` / `timestamp` / `distinctId`（用户ID或匿名ID） |
| 可选维度 | `sessionId` / `platform` / `appVersion` / `userAgent` / `ip` / `country` / `referrer` |

### 1.3 关键准则

1. **不影响主流程**：所有埋点调用必须 `fire-and-forget`（异步、try-catch 静默失败、超时熔断）
2. **前后端双采集**：增长事件（注册、登录、付费）必须同时在前后端埋点（前端可信度低，后端兜底）
3. **稳定的 distinct_id**：登录前用匿名 ID，登录后调用 `identify()` 合并；服务端事件直接使用 userId
4. **采样控制**：高频事件（如 `community.post.viewed`）支持采样率配置，降低存储成本
5. **版本化**：重大语义变更使用版本后缀（如 `community.post.viewed_v2`），保留历史数据
6. **过滤内部用户**：管理员/测试账号产生的事件标记 `internal=true`，不计入统计指标

---

## 二、事件目录（v2.0 完整版）

### 2.1 内容创作（content）

| 事件名 | 触发时机 | 关键属性 | 采样率 |
|---|---|---|---|
| `content.post.created` | 帖子创建成功 | `postId, type, category, tagsCount, hasImage, wordCount` | 100% |
| `content.post.updated` | 帖子编辑保存 | `postId, fields[]` | 100% |
| `content.post.deleted` | 帖子删除 | `postId, reason` | 100% |
| `content.note.created` | 笔记创建 | `noteId, folderId, attachmentCount` | 100% |
| `content.note.updated` | 笔记保存 | `noteId, wordCount, autoSave` | 30% |
| `content.note.published` | 笔记发布为公开链接 | `noteId, linkId, expireAt` | 100% |
| `content.idea.created` | Idea 发布 | `ideaId, tagsCount` | 100% |
| `content.video.uploaded` | 视频上传完成 | `videoId, sizeBytes, durationMs` | 100% |
| `content.column.created` | 创建专栏 | `columnId, isPaid` | 100% |

### 2.2 社区互动（community）

| 事件名 | 触发时机 | 关键属性 | 采样率 |
|---|---|---|---|
| `community.post.viewed` | 帖子详情页打开 ≥3 秒 | `postId, authorId, source, position` | 30% |
| `community.post.liked` | 点赞 | `postId, authorId` | 100% |
| `community.post.unliked` | 取消点赞 | `postId, authorId` | 100% |
| `community.post.commented` | 提交评论 | `postId, commentId, isReply, contentLength` | 100% |
| `community.post.bookmarked` | 收藏 | `postId, authorId` | 100% |
| `community.post.shared` | 转发/分享 | `postId, channel` | 100% |
| `community.comment.liked` | 评论点赞 | `commentId, postId` | 100% |
| `community.idea.liked` | Idea 点赞 | `ideaId` | 100% |
| `community.idea.commented` | Idea 评论 | `ideaId, commentId` | 100% |

### 2.3 资源行为（resource）

| 事件名 | 触发时机 | 关键属性 |
|---|---|---|
| `resource.viewed` | 资源详情页 ≥3s | `resourceType, resourceId, ownerId` |
| `resource.downloaded` | 下载点击 | `resourceType, resourceId, fileSize` |
| `resource.purchased` | 购买成功 | `resourceType, resourceId, amount, currency` |
| `resource.rated` | 评分 | `resourceType, resourceId, rating` |

资源类型：`model` `dataset` `tool` `skill` `mcp` `service`

### 2.4 社交关系（social）

| 事件名 | 触发时机 | 关键属性 |
|---|---|---|
| `social.user.followed` | 关注用户 | `targetUserId, source` |
| `social.user.unfollowed` | 取关 | `targetUserId` |
| `social.profile.viewed` | 个人主页访问 | `targetUserId` |
| `social.message.sent` | 私信发送 | `recipientId, messageType` |

### 2.5 搜索行为（search）

| 事件名 | 触发时机 | 关键属性 |
|---|---|---|
| `search.queried` | 提交搜索 | `query, scope, resultsCount` |
| `search.result.clicked` | 点击搜索结果 | `query, resultId, resultType, position` |
| `search.no_results` | 0 结果搜索 | `query, scope` |

### 2.6 AI 使用（ai）

| 事件名 | 触发时机 | 关键属性 |
|---|---|---|
| `ai.chat.started` | 开始 AI 对话 | `model, source` |
| `ai.chat.message_sent` | 发送消息 | `model, tokensIn` |
| `ai.generation.completed` | 生成完成 | `model, tokensOut, durationMs, cost` |
| `ai.tool.invoked` | 工具调用 | `toolName, success` |

### 2.7 用户生命周期（user）

| 事件名 | 触发时机 | 关键属性 | 采样率 |
|---|---|---|---|
| `user.registered` | 注册成功 | `method, channel, hasInvite` | 100% |
| `user.login` | 登录成功 | `method, isFirstLoginToday` | 100% |
| `user.logout` | 退出 | - | 100% |
| `user.profile.updated` | 资料编辑 | `fields[]` | 100% |
| `user.verification.submitted` | 提交实名 | `type` | 100% |
| `user.verification.approved` | 实名通过 | `type` | 100% |
| `user.wallet.recharged` | 充值 | `amount, currency, channel` | 100% |
| `user.withdrawal.requested` | 提现申请 | `amount, currency` | 100% |

### 2.8 治理与风控（moderation）

| 事件名 | 触发时机 | 关键属性 |
|---|---|---|
| `moderation.report.submitted` | 用户举报 | `targetType, targetId, reason` |
| `moderation.content.removed` | 内容下架 | `targetType, targetId, operatorId, reason` |
| `moderation.content.approved` | 内容过审 | `targetType, targetId, operatorId` |
| `moderation.user.suspended` | 用户冻结 | `targetUserId, operatorId, reason` |
| `moderation.user.activated` | 用户解冻 | `targetUserId, operatorId` |

---

## 三、数据架构

### 3.1 存储分层

```
[前端 SDK / 后端 publishTrackEvent]
            │
            ▼
[Redis Stream: track:events:stream]   ← 缓冲队列（避免阻塞主流程）
            │
            ▼  （Worker 异步消费）
[PostgreSQL: track_events 表]         ← 原始事件存储（明细查询）
            │
            ▼  （定时任务每日聚合）
[PostgreSQL: track_daily_metrics 表]  ← 预聚合指标（折线图查询加速）
```

### 3.2 表结构

#### `track_events`（原始事件）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | cuid | 主键 |
| `eventName` | string | 事件名（已索引） |
| `category` | string | 业务域（已索引） |
| `userId` | string? | 用户 ID（匿名为 null） |
| `distinctId` | string | 稳定标识（用户 ID 或匿名 ID） |
| `sessionId` | string? | 会话 ID |
| `properties` | jsonb | 事件属性 |
| `context` | jsonb | 平台/IP/UA 等环境信息 |
| `internal` | boolean | 是否内部用户（不计入指标） |
| `occurredAt` | timestamp | 事件发生时间（已索引） |
| `ingestedAt` | timestamp | 入库时间 |

**索引**：`(category, occurredAt)`、`(eventName, occurredAt)`、`(userId, occurredAt)`

#### `track_daily_metrics`（按日预聚合）

| 字段 | 类型 | 说明 |
|---|---|---|
| `date` | date | 日期 |
| `eventName` | string | 事件名 |
| `eventCount` | int | 事件总数 |
| `uniqueUsers` | int | 去重用户数 |
| `uniqueSessions` | int | 去重会话数 |

**唯一索引**：`(date, eventName)`

#### `track_rules`（采集规则，已存在）

| 字段 | 类型 | 说明 |
|---|---|---|
| `eventName` | string | 事件名（唯一） |
| `enabled` | boolean | 是否采集 |
| `sampleRate` | float | 采样率 0~1 |
| `retentionDays` | int | 保留天数（用于清理 raw 表） |

### 3.3 异步队列流程

```
publishTrackEvent(event)
  │
  ├─ 1. 检查规则缓存（Redis hash, TTL 60s）
  │     └─ 不存在或已禁用 → 直接丢弃
  │
  ├─ 2. 应用采样率（Math.random() > sampleRate → 丢弃）
  │
  ├─ 3. XADD track:events:stream（设置 MAXLEN ~ 100000 防爆）
  │
  └─ 4. 立即返回（不阻塞主流程）

后台 Worker（每 1s 轮询）
  │
  ├─ XREADGROUP 拉取最多 200 条
  ├─ 批量 INSERT track_events（事务，单批 < 500ms）
  ├─ 同步更新 Redis 实时计数器
  │     ZINCRBY track:counter:hourly:<eventName> 1 <yyyymmddhh>
  └─ XACK 确认

每日聚合 Cron（北京时间 02:00）
  │
  ├─ 计算昨日各事件 count / unique users / sessions
  ├─ UPSERT track_daily_metrics
  └─ 清理超过 retentionDays 的 raw 数据
```

### 3.4 容错设计

| 风险 | 应对策略 |
|---|---|
| Redis 宕机 | publishTrackEvent 静默失败，主业务继续 |
| Worker 崩溃 | Stream 持久化，重启后从 last ack 继续；分组消费防重复 |
| 数据库慢 | 单批最大 200 条 + 超时熔断 5s + 限流降级 |
| 流量激增 | Stream MAXLEN=100000 自动丢弃最旧事件；采样率动态调整 |
| 内部测试干扰 | 自动识别 admin/test 账号 → `internal=true` |

---

## 四、监控告警（后台数据统计模块）

### 4.1 时间维度

| 维度 | 数据源 | 粒度 |
|---|---|---|
| 今日（24h） | `track_events` 实时查询 | 小时 |
| 近 7 天 | `track_daily_metrics` | 天 |
| 近 30 天 | `track_daily_metrics` | 天 |
| 近 90 天 | `track_daily_metrics` | 天 |
| 至今 | `track_daily_metrics` | 周 |

### 4.2 监控指标卡片

按业务关键指标分组展示，每张卡片支持点击进入详情折线图：

- **增长指标**：日新增注册、日活跃用户（DAU）、登录次数
- **内容指标**：日新增帖子、日新增笔记、日新增 Idea、日发布视频
- **互动指标**：点赞数、评论数、收藏数、分享数
- **资源指标**：资源浏览、下载、购买
- **社交指标**：关注、私信
- **搜索指标**：搜索次数、零结果率
- **AI 指标**：AI 对话数、token 消耗、生成成功率
- **风控指标**：举报数、下架数、冻结数

### 4.3 折线图功能

- 支持切换时间维度：今日 / 7天 / 30天 / 90天 / 至今
- 支持单事件或多事件叠加对比
- 支持显示移动平均线（7 天）
- 支持下钻：点击数据点查看明细事件列表

### 4.4 告警规则（可配置）

| 类型 | 示例 |
|---|---|
| 阈值告警 | 日举报数 > 50 → 通知管理员 |
| 同比下降 | DAU 比上周同期下降 30% → 通知 |
| 异常激增 | 单事件 1 小时内激增 5 倍 → 风险预警（疑似刷量） |

---

## 五、实施清单

- [x] Prisma 模型：`TrackEvent` / `TrackRule`
- [ ] 新增 `TrackDailyMetric` 模型
- [ ] 改造 `community-events.ts`：使用 Redis Stream + 异步 Worker
- [ ] 新增 Worker 进程：`track-worker.ts`
- [ ] 新增每日聚合 Cron：`track-aggregator.ts`
- [ ] 接入业务路由埋点：notes / ideas / models / datasets / tools / videos / search / messages / withdrawals / verification
- [ ] 重建后台「数据统计」页面：含监控卡片 + 多维度折线图
- [ ] 前端 SDK 优化：注册节流、防重复、平滑降级
