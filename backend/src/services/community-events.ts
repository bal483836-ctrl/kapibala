/**
 * 社区埋点事件服务
 * 定义所有社区行为的埋点事件类型、采集规则和上报逻辑
 */

import { redis } from '../db/redis.js'
import { prisma } from '../db/prisma.js'

// ===== 事件分类 =====
export type TrackCategory =
  | 'content'    // 内容创作
  | 'community'  // 社区互动
  | 'resource'   // 资源行为
  | 'social'     // 社交关系
  | 'search'     // 搜索行为
  | 'ai'         // AI 使用
  | 'user'       // 用户生命周期
  | 'moderation' // 举报/风控

// ===== 事件名枚举 =====
export type TrackEventName =
  // 内容创作
  | 'content.post.created'
  | 'content.post.updated'
  | 'content.post.deleted'
  | 'content.note.created'
  | 'content.note.updated'
  | 'content.note.published'
  // 社区互动
  | 'community.post.liked'
  | 'community.post.unliked'
  | 'community.post.commented'
  | 'community.post.shared'
  | 'community.post.viewed'
  | 'community.post.bookmarked'
  | 'community.comment.liked'
  // 资源行为
  | 'resource.viewed'
  | 'resource.downloaded'
  | 'resource.purchased'
  | 'resource.rated'
  // 社交关系
  | 'social.followed'
  | 'social.unfollowed'
  | 'social.profile.viewed'
  // 搜索行为
  | 'search.queried'
  | 'search.result.clicked'
  | 'search.filter.applied'
  // AI 使用
  | 'ai.chat.started'
  | 'ai.chat.message.sent'
  | 'ai.generation.completed'
  | 'ai.model.selected'
  // 用户生命周期
  | 'user.registered'
  | 'user.login'
  | 'user.logout'
  | 'user.profile.updated'
  | 'user.avatar.updated'
  // 举报/风控
  | 'moderation.report.submitted'
  | 'moderation.content.removed'
  | 'moderation.user.suspended'

// ===== 事件 Payload =====
export interface TrackEventPayload {
  eventName: TrackEventName | string
  category: TrackCategory
  userId?: string | null
  sessionId?: string
  properties?: Record<string, unknown>
  context?: {
    platform?: 'web' | 'mobile' | 'api'
    page?: string
    referrer?: string
    ip?: string
    userAgent?: string
  }
  triggeredAt?: number
}

// Redis Stream key
const TRACK_STREAM_KEY = 'kpbl:track-stream'
// Redis 实时统计 key（按小时）
const TRACK_COUNTER_PREFIX = 'kpbl:track:count:'

/**
 * 发布埋点事件到 Redis Stream
 * 异步消费写入 PostgreSQL，不阻塞主请求
 */
export async function publishTrackEvent(payload: TrackEventPayload): Promise<void> {
  try {
    const entry = {
      eventName: payload.eventName,
      category: payload.category,
      userId: payload.userId || '',
      sessionId: payload.sessionId || '',
      properties: JSON.stringify(payload.properties || {}),
      context: JSON.stringify(payload.context || {}),
      triggeredAt: String(payload.triggeredAt || Date.now()),
    }
    // 写入 Redis Stream（最多保留 10000 条）
    await redis.xadd(TRACK_STREAM_KEY, 'MAXLEN', '~', '10000', '*', ...Object.entries(entry).flat())
    // 更新实时计数器（按小时）
    const hourKey = `${TRACK_COUNTER_PREFIX}${new Date().toISOString().slice(0, 13)}`
    await redis.incr(hourKey)
    await redis.expire(hourKey, 86400 * 2) // 保留 2 天
    // 按事件名计数
    const eventKey = `${TRACK_COUNTER_PREFIX}event:${payload.eventName}:${new Date().toISOString().slice(0, 10)}`
    await redis.incr(eventKey)
    await redis.expire(eventKey, 86400 * 7) // 保留 7 天
  } catch {
    // 埋点失败不影响主流程
  }
}

/**
 * 批量上报事件（前端 SDK 调用）
 * 直接写入 PostgreSQL（小批量）或 Redis Stream（大批量）
 */
export async function batchPublishTrackEvents(events: TrackEventPayload[]): Promise<{ accepted: number }> {
  if (!events || events.length === 0) return { accepted: 0 }
  const limited = events.slice(0, 50) // 最多 50 条/次

  // 获取启用的规则
  const rules = await getEnabledRules()
  const ruleMap = new Map(rules.map(r => [r.eventName, r]))

  const accepted: typeof limited = []
  for (const ev of limited) {
    const rule = ruleMap.get(ev.eventName)
    // 如果规则存在且禁用，跳过
    if (rule && !rule.enabled) continue
    // 采样率过滤
    const sampleRate = rule?.sampleRate ?? 1.0
    if (Math.random() > sampleRate) continue
    accepted.push(ev)
  }

  // 批量写入 PostgreSQL
  if (accepted.length > 0) {
    await prisma.trackEvent.createMany({
      data: accepted.map(ev => ({
        eventName: ev.eventName,
        category: ev.category,
        userId: ev.userId || null,
        sessionId: ev.sessionId || null,
        properties: ev.properties || {},
        context: ev.context || {},
      })),
    })
    // 同步更新 Redis 计数
    for (const ev of accepted) {
      await publishTrackEvent(ev).catch(() => undefined)
    }
  }

  return { accepted: accepted.length }
}

// ===== 规则缓存 =====
let _rulesCache: Array<{ eventName: string; enabled: boolean; sampleRate: number }> | null = null
let _rulesCacheAt = 0

async function getEnabledRules() {
  // 5 分钟缓存
  if (_rulesCache && Date.now() - _rulesCacheAt < 300_000) return _rulesCache
  const rules = await prisma.trackRule.findMany({ select: { eventName: true, enabled: true, sampleRate: true } })
  _rulesCache = rules
  _rulesCacheAt = Date.now()
  return rules
}

export function invalidateRulesCache() {
  _rulesCache = null
}

// ===== 默认规则种子数据 =====
export const DEFAULT_TRACK_RULES: Array<{
  eventName: string
  category: string
  enabled: boolean
  sampleRate: number
  retentionDays: number
  description: string
}> = [
  // 内容创作
  { eventName: 'content.post.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '用户发布帖子' },
  { eventName: 'content.post.updated', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '用户编辑帖子' },
  { eventName: 'content.post.deleted', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '帖子被删除' },
  { eventName: 'content.note.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '用户创建笔记' },
  { eventName: 'content.note.published', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '笔记转为公开' },
  // 社区互动
  { eventName: 'community.post.liked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '点赞帖子' },
  { eventName: 'community.post.commented', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '评论帖子' },
  { eventName: 'community.post.shared', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '分享帖子' },
  { eventName: 'community.post.viewed', category: 'community', enabled: true, sampleRate: 0.3, retentionDays: 30, description: '浏览帖子（30% 采样）' },
  { eventName: 'community.post.bookmarked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '收藏帖子' },
  // 资源行为
  { eventName: 'resource.viewed', category: 'resource', enabled: true, sampleRate: 0.5, retentionDays: 30, description: '浏览资源（50% 采样）' },
  { eventName: 'resource.downloaded', category: 'resource', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '下载资源' },
  { eventName: 'resource.purchased', category: 'resource', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '购买资源' },
  // 社交关系
  { eventName: 'social.followed', category: 'social', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '关注用户' },
  { eventName: 'social.unfollowed', category: 'social', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '取消关注' },
  // 搜索行为
  { eventName: 'search.queried', category: 'search', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '执行搜索' },
  { eventName: 'search.result.clicked', category: 'search', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '点击搜索结果' },
  // AI 使用
  { eventName: 'ai.chat.started', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '发起 AI 对话' },
  { eventName: 'ai.generation.completed', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 180, description: 'AI 生成完成' },
  { eventName: 'ai.model.selected', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '选择 AI 模型' },
  // 用户生命周期
  { eventName: 'user.registered', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 3650, description: '用户注册' },
  { eventName: 'user.login', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '用户登录' },
  { eventName: 'user.profile.updated', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '更新用户资料' },
  // 举报/风控
  { eventName: 'moderation.report.submitted', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '提交举报' },
  { eventName: 'moderation.content.removed', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '内容被下架' },
  { eventName: 'moderation.user.suspended', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '用户被冻结' },
]
