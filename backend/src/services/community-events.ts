/**
 * Kapibala 社区埋点服务 v2.0
 *
 * 设计原则：
 * 1. 不阻塞主流程：所有 publishTrackEvent 调用 fire-and-forget，超时熔断 200ms
 * 2. 异步队列：事件先入 Redis Stream，后台 Worker 批量消费写入 PostgreSQL
 * 3. 采样控制：高频事件按规则采样，降低存储成本
 * 4. 容错降级：Redis 不可用时静默失败；DB 不可用时事件保留在 Stream 中等待恢复
 *
 * 参考：PostHog / Mixpanel / Amplitude / Snowplow 行业最佳实践
 */

import { redis, isRedisReady } from '../db/redis.js'
import { prisma } from '../db/prisma.js'

// ===== 业务域 =====
export type TrackCategory =
  | 'content'    // 内容创作
  | 'community'  // 社区互动
  | 'resource'   // 资源行为
  | 'social'     // 社交关系
  | 'search'     // 搜索行为
  | 'ai'         // AI 使用
  | 'user'       // 用户生命周期
  | 'moderation' // 治理与风控

// ===== 事件名枚举（统一规范 domain.object.action）=====
export type TrackEventName =
  // ----- content -----
  | 'content.post.created'
  | 'content.post.updated'
  | 'content.post.deleted'
  | 'content.note.created'
  | 'content.note.updated'
  | 'content.note.published'
  | 'content.idea.created'
  | 'content.video.uploaded'
  | 'content.column.created'
  // ----- community -----
  | 'community.post.viewed'
  | 'community.post.liked'
  | 'community.post.unliked'
  | 'community.post.commented'
  | 'community.post.bookmarked'
  | 'community.post.shared'
  | 'community.comment.liked'
  | 'community.idea.liked'
  | 'community.idea.commented'
  // ----- resource -----
  | 'resource.viewed'
  | 'resource.downloaded'
  | 'resource.purchased'
  | 'resource.rated'
  // ----- social -----
  | 'social.user.followed'
  | 'social.user.unfollowed'
  | 'social.profile.viewed'
  | 'social.message.sent'
  // ----- search -----
  | 'search.queried'
  | 'search.result.clicked'
  | 'search.no_results'
  // ----- ai -----
  | 'ai.chat.started'
  | 'ai.chat.message_sent'
  | 'ai.generation.completed'
  | 'ai.tool.invoked'
  // ----- user -----
  | 'user.registered'
  | 'user.login'
  | 'user.logout'
  | 'user.profile.updated'
  | 'user.verification.submitted'
  | 'user.verification.approved'
  | 'user.wallet.recharged'
  | 'user.withdrawal.requested'
  // ----- moderation -----
  | 'moderation.report.submitted'
  | 'moderation.content.removed'
  | 'moderation.content.approved'
  | 'moderation.user.suspended'
  | 'moderation.user.activated'

export interface TrackEventPayload {
  eventName: TrackEventName | string
  category: TrackCategory
  /** 已登录用户ID；服务端事件必填，匿名事件传 null */
  userId?: string | null
  /** 稳定标识（用户ID或匿名ID），未提供时由服务自动填充 */
  distinctId?: string
  sessionId?: string
  properties?: Record<string, unknown>
  context?: {
    platform?: 'web' | 'mobile' | 'api' | 'admin'
    page?: string
    referrer?: string
    ip?: string
    userAgent?: string
  }
  /** 事件实际发生时间，缺省为服务端当前时间 */
  occurredAt?: number
  /** 是否内部测试账号产生（不计入指标） */
  internal?: boolean
}

// ===== Redis 键名 =====
const STREAM_KEY = 'kpbl:track:stream'
const STREAM_GROUP = 'kpbl:track:worker'
const STREAM_MAXLEN = 100_000
const RULES_CACHE_KEY = 'kpbl:track:rules'
const RULES_CACHE_TTL = 60 // 秒
const REALTIME_HOURLY_PREFIX = 'kpbl:track:hourly'

// ===== 异步发布事件 =====
/**
 * 发布单条埋点事件到 Redis Stream（非阻塞）
 * 不会抛出异常，所有错误内部消化
 */
export async function publishTrackEvent(payload: TrackEventPayload): Promise<void> {
  // 主流程优先：使用超时保护，最多等待 200ms
  const timer = setTimeout(() => undefined, 0)
  try {
    await Promise.race([
      _publishInternal(payload),
      new Promise<void>((resolve) => setTimeout(resolve, 200)),
    ])
  } catch {
    // 静默失败，绝不影响主业务
  } finally {
    clearTimeout(timer)
  }
}

async function _publishInternal(payload: TrackEventPayload): Promise<void> {
  // 0. Redis 不可用时直接跳过，避免报错
  if (!isRedisReady()) return
  // 1. 检查规则
  const rule = await getRule(payload.eventName)
  if (rule && !rule.enabled) return
  const sampleRate = rule?.sampleRate ?? 1.0
  if (sampleRate < 1.0 && Math.random() > sampleRate) return

  // 2. 拼装序列化数据
  const distinctId = payload.distinctId || payload.userId || `anon_${payload.sessionId || 'unknown'}`
  const occurredAt = payload.occurredAt || Date.now()
  const fields: Record<string, string> = {
    eventName: String(payload.eventName),
    category: String(payload.category),
    userId: payload.userId || '',
    distinctId,
    sessionId: payload.sessionId || '',
    properties: JSON.stringify(payload.properties || {}),
    context: JSON.stringify(payload.context || {}),
    internal: payload.internal ? '1' : '0',
    occurredAt: String(occurredAt),
  }

  // 3. 写入 Stream（capped）
  const args: string[] = []
  for (const [k, v] of Object.entries(fields)) { args.push(k, v) }
  await redis.xadd(STREAM_KEY, 'MAXLEN', '~', String(STREAM_MAXLEN), '*', ...args)

  // 4. 实时计数器（按小时，主要给后台事件流和告警使用）
  if (!payload.internal) {
    const hourBucket = new Date(occurredAt).toISOString().slice(0, 13).replace('T', ':')
    const key = `${REALTIME_HOURLY_PREFIX}:${payload.eventName}:${hourBucket}`
    redis.incr(key).catch(() => undefined)
    redis.expire(key, 86400 * 3).catch(() => undefined) // 实时计数保留 3 天
  }
}

// ===== 批量发布（前端 SDK 调用入口）=====
export async function batchPublishTrackEvents(
  events: TrackEventPayload[]
): Promise<{ accepted: number; rejected: number }> {
  if (!events || events.length === 0) return { accepted: 0, rejected: 0 }
  const limited = events.slice(0, 50)
  let accepted = 0
  let rejected = 0
  await Promise.all(
    limited.map(async (ev) => {
      try {
        await _publishInternal(ev)
        accepted++
      } catch {
        rejected++
      }
    })
  )
  return { accepted, rejected }
}

// ===== 规则缓存 =====
type RuleSnapshot = { eventName: string; enabled: boolean; sampleRate: number }
let _rulesMap: Map<string, RuleSnapshot> | null = null
let _rulesLoadedAt = 0

async function getRule(eventName: string): Promise<RuleSnapshot | null> {
  if (!_rulesMap || Date.now() - _rulesLoadedAt > RULES_CACHE_TTL * 1000) {
    try {
      const all = await prisma.trackRule.findMany({
        select: { eventName: true, enabled: true, sampleRate: true }
      })
      _rulesMap = new Map(all.map(r => [r.eventName, r]))
      _rulesLoadedAt = Date.now()
    } catch {
      // 数据库不可用时不更新缓存，使用旧值
      if (!_rulesMap) _rulesMap = new Map()
    }
  }
  return _rulesMap.get(eventName) || null
}

export function invalidateRulesCache() {
  _rulesMap = null
  _rulesLoadedAt = 0
}

// ===== Worker：消费 Redis Stream 写入 PostgreSQL =====
const WORKER_CONSUMER_NAME = `worker-${process.pid}`
const WORKER_BATCH_SIZE = 200
const WORKER_BLOCK_MS = 1000

let _workerRunning = false

/**
 * 启动埋点 Worker（在 backend 启动时调用一次）
 */
export async function startTrackWorker(): Promise<void> {
  if (_workerRunning) return
  _workerRunning = true

  // 确保消费者组存在
  try {
    await redis.xgroup('CREATE', STREAM_KEY, STREAM_GROUP, '$', 'MKSTREAM')
  } catch (err: unknown) {
    // BUSYGROUP 表示组已存在，忽略
    if (!String((err as Error)?.message || '').includes('BUSYGROUP')) {
      console.warn('[track-worker] xgroup create failed:', err)
    }
  }

  // 启动消费循环
  void runWorkerLoop()
  console.log('[track-worker] started')
}

export function stopTrackWorker() {
  _workerRunning = false
}

async function runWorkerLoop(): Promise<void> {
  while (_workerRunning) {
    try {
      const result = await redis.xreadgroup(
        'GROUP', STREAM_GROUP, WORKER_CONSUMER_NAME,
        'COUNT', String(WORKER_BATCH_SIZE),
        'BLOCK', String(WORKER_BLOCK_MS),
        'STREAMS', STREAM_KEY, '>'
      )
      if (!result || !Array.isArray(result) || result.length === 0) continue

      const messages = (result[0] as [string, [string, string[]][]])[1] || []
      if (messages.length === 0) continue

      const ackIds: string[] = []
      const records: Array<{
        eventName: string
        category: string
        userId: string | null
        distinctId: string
        sessionId: string | null
        properties: Record<string, unknown>
        context: Record<string, unknown>
        internal: boolean
        occurredAt: Date
      }> = []

      for (const [id, fields] of messages) {
        const obj = parseFields(fields)
        records.push({
          eventName: obj.eventName || 'unknown',
          category: obj.category || 'unknown',
          userId: obj.userId || null,
          distinctId: obj.distinctId || `anon_${id}`,
          sessionId: obj.sessionId || null,
          properties: safeJson(obj.properties),
          context: safeJson(obj.context),
          internal: obj.internal === '1',
          occurredAt: obj.occurredAt ? new Date(Number(obj.occurredAt)) : new Date(),
        })
        ackIds.push(id)
      }

      // 批量写入数据库
      try {
        await prisma.trackEvent.createMany({ data: records as any, skipDuplicates: false })
        if (ackIds.length > 0) {
          await redis.xack(STREAM_KEY, STREAM_GROUP, ...ackIds)
        }
      } catch (err) {
        console.warn('[track-worker] batch insert failed, will retry:', err)
        // 不 ACK，下次仍会消费（pending list）
        await sleep(2000)
      }
    } catch (err) {
      console.warn('[track-worker] loop error:', err)
      await sleep(3000)
    }
  }
}

function parseFields(fields: string[]): Record<string, string> {
  const obj: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) {
    obj[fields[i]] = fields[i + 1]
  }
  return obj
}

function safeJson(s: string | undefined): Record<string, unknown> {
  if (!s) return {}
  try { return JSON.parse(s) } catch { return {} }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// ===== 每日聚合任务 =====
/**
 * 把昨日（UTC）的 raw 事件聚合到 TrackDailyMetric 表
 * 由 Cron 每日 02:00 调用（或手动触发）
 */
export async function aggregateDailyMetrics(targetDate?: Date): Promise<{ days: number; events: number }> {
  const now = targetDate || new Date(Date.now() - 86400_000) // 默认昨天
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const dayEnd = new Date(dayStart.getTime() + 86400_000)

  // 按 eventName + category 聚合
  const grouped = await prisma.$queryRaw<Array<{
    eventName: string
    category: string
    eventCount: bigint
    uniqueUsers: bigint
    uniqueSessions: bigint
  }>>`
    SELECT
      "eventName",
      "category",
      COUNT(*)::bigint AS "eventCount",
      COUNT(DISTINCT "distinctId")::bigint AS "uniqueUsers",
      COUNT(DISTINCT "sessionId") FILTER (WHERE "sessionId" IS NOT NULL)::bigint AS "uniqueSessions"
    FROM "TrackEvent"
    WHERE "occurredAt" >= ${dayStart} AND "occurredAt" < ${dayEnd}
      AND "internal" = false
    GROUP BY "eventName", "category"
  `

  let written = 0
  for (const row of grouped) {
    await prisma.trackDailyMetric.upsert({
      where: { date_eventName: { date: dayStart, eventName: row.eventName } },
      create: {
        date: dayStart,
        eventName: row.eventName,
        category: row.category,
        eventCount: Number(row.eventCount),
        uniqueUsers: Number(row.uniqueUsers),
        uniqueSessions: Number(row.uniqueSessions),
      },
      update: {
        eventCount: Number(row.eventCount),
        uniqueUsers: Number(row.uniqueUsers),
        uniqueSessions: Number(row.uniqueSessions),
      },
    })
    written++
  }
  return { days: 1, events: written }
}

/**
 * 清理过期 raw 数据（依据 TrackRule.retentionDays）
 */
export async function cleanupExpiredEvents(): Promise<{ deleted: number }> {
  const rules = await prisma.trackRule.findMany({ select: { eventName: true, retentionDays: true } })
  let total = 0
  for (const rule of rules) {
    const cutoff = new Date(Date.now() - rule.retentionDays * 86400_000)
    const r = await prisma.trackEvent.deleteMany({
      where: { eventName: rule.eventName, occurredAt: { lt: cutoff } },
    })
    total += r.count
  }
  return { deleted: total }
}

// ===== 默认采集规则种子（v2.0 完整版）=====
export const DEFAULT_TRACK_RULES: Array<{
  eventName: string
  category: TrackCategory
  enabled: boolean
  sampleRate: number
  retentionDays: number
  description: string
}> = [
  // content
  { eventName: 'content.post.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '帖子发布成功' },
  { eventName: 'content.post.updated', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '帖子被编辑' },
  { eventName: 'content.post.deleted', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '帖子被删除' },
  { eventName: 'content.note.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '笔记创建' },
  { eventName: 'content.note.updated', category: 'content', enabled: true, sampleRate: 0.3, retentionDays: 30, description: '笔记保存（30% 采样）' },
  { eventName: 'content.note.published', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '笔记发布为公开链接' },
  { eventName: 'content.idea.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: 'Idea 发布' },
  { eventName: 'content.video.uploaded', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '视频上传完成' },
  { eventName: 'content.column.created', category: 'content', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '专栏创建' },

  // community
  { eventName: 'community.post.viewed', category: 'community', enabled: true, sampleRate: 0.3, retentionDays: 30, description: '帖子浏览（30% 采样）' },
  { eventName: 'community.post.liked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '帖子点赞' },
  { eventName: 'community.post.unliked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 30, description: '取消点赞' },
  { eventName: 'community.post.commented', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '帖子评论' },
  { eventName: 'community.post.bookmarked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '帖子收藏' },
  { eventName: 'community.post.shared', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: '帖子分享' },
  { eventName: 'community.comment.liked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '评论点赞' },
  { eventName: 'community.idea.liked', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 90, description: 'Idea 点赞' },
  { eventName: 'community.idea.commented', category: 'community', enabled: true, sampleRate: 1.0, retentionDays: 180, description: 'Idea 评论' },

  // resource
  { eventName: 'resource.viewed', category: 'resource', enabled: true, sampleRate: 0.5, retentionDays: 30, description: '资源浏览（50% 采样）' },
  { eventName: 'resource.downloaded', category: 'resource', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '资源下载' },
  { eventName: 'resource.purchased', category: 'resource', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '资源购买' },
  { eventName: 'resource.rated', category: 'resource', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '资源评分' },

  // social
  { eventName: 'social.user.followed', category: 'social', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '关注用户' },
  { eventName: 'social.user.unfollowed', category: 'social', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '取消关注' },
  { eventName: 'social.profile.viewed', category: 'social', enabled: true, sampleRate: 0.3, retentionDays: 30, description: '个人主页浏览' },
  { eventName: 'social.message.sent', category: 'social', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '私信发送' },

  // search
  { eventName: 'search.queried', category: 'search', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '搜索查询' },
  { eventName: 'search.result.clicked', category: 'search', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '点击搜索结果' },
  { eventName: 'search.no_results', category: 'search', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '零结果搜索' },

  // ai
  { eventName: 'ai.chat.started', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 180, description: 'AI 对话开始' },
  { eventName: 'ai.chat.message_sent', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 90, description: 'AI 消息发送' },
  { eventName: 'ai.generation.completed', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 180, description: 'AI 生成完成' },
  { eventName: 'ai.tool.invoked', category: 'ai', enabled: true, sampleRate: 1.0, retentionDays: 90, description: 'AI 工具调用' },

  // user
  { eventName: 'user.registered', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 3650, description: '用户注册' },
  { eventName: 'user.login', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 90, description: '用户登录' },
  { eventName: 'user.logout', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 30, description: '用户退出' },
  { eventName: 'user.profile.updated', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '更新资料' },
  { eventName: 'user.verification.submitted', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '提交实名认证' },
  { eventName: 'user.verification.approved', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '实名通过' },
  { eventName: 'user.wallet.recharged', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '钱包充值' },
  { eventName: 'user.withdrawal.requested', category: 'user', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '提现申请' },

  // moderation
  { eventName: 'moderation.report.submitted', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '提交举报' },
  { eventName: 'moderation.content.removed', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '内容下架' },
  { eventName: 'moderation.content.approved', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '内容过审' },
  { eventName: 'moderation.user.suspended', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 1095, description: '用户冻结' },
  { eventName: 'moderation.user.activated', category: 'moderation', enabled: true, sampleRate: 1.0, retentionDays: 365, description: '用户解冻' },
]
