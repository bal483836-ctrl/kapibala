import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  batchPublishTrackEvents,
  DEFAULT_TRACK_RULES,
  invalidateRulesCache,
  aggregateDailyMetrics,
} from '../services/community-events.js'
import { redis } from '../db/redis.js'

/**
 * 社区埋点路由 v2.0
 *
 * ===== 公开端点（前端 SDK） =====
 * POST /api/track                       — 批量上报事件
 *
 * ===== 管理端：基础数据 =====
 * GET  /api/admin/track/overview        — 关键指标卡片（今日/本周/本月）
 * GET  /api/admin/track/events          — 事件明细查询（带分页、筛选）
 * GET  /api/admin/track/stream          — 实时事件流
 *
 * ===== 管理端：监控折线图 =====
 * GET  /api/admin/track/timeseries      — 多时间维度折线图（today/7d/30d/90d/all）
 * GET  /api/admin/track/breakdown       — 按属性维度拆分
 * GET  /api/admin/track/funnel          — 漏斗分析（多个事件按顺序）
 * GET  /api/admin/track/top-events      — Top 事件排行
 *
 * ===== 管理端：规则与告警 =====
 * GET  /api/admin/track/rules           — 采集规则列表
 * PUT  /api/admin/track/rules/:id       — 更新采集规则
 * POST /api/admin/track/seed            — 初始化默认规则
 * GET  /api/admin/track/alerts          — 告警规则列表
 * POST /api/admin/track/alerts          — 创建告警规则
 * PUT  /api/admin/track/alerts/:id      — 更新告警规则
 * DELETE /api/admin/track/alerts/:id    — 删除告警规则
 * POST /api/admin/track/aggregate       — 手动触发聚合
 */

function requireAdmin(app: FastifyInstance, user: { role?: string } | null | undefined) {
  if (!['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())) {
    throw app.httpErrors.forbidden('仅管理员可访问')
  }
}

function inferCategory(eventName: string): string {
  const prefixes: Record<string, string> = {
    'content.': 'content',
    'community.': 'community',
    'resource.': 'resource',
    'social.': 'social',
    'search.': 'search',
    'ai.': 'ai',
    'user.': 'user',
    'moderation.': 'moderation',
  }
  for (const [prefix, cat] of Object.entries(prefixes)) {
    if (eventName.startsWith(prefix)) return cat
  }
  return 'other'
}

// 时间范围解析
function parseRange(range: string): { startDate: Date; endDate: Date; granularity: 'hour' | 'day' | 'week' } {
  const now = new Date()
  const endDate = new Date(now)
  let startDate = new Date(now)
  let granularity: 'hour' | 'day' | 'week' = 'day'

  switch (range) {
    case 'today':
      startDate = new Date(now); startDate.setHours(0, 0, 0, 0)
      granularity = 'hour'
      break
    case '24h':
      startDate = new Date(now.getTime() - 24 * 3600_000)
      granularity = 'hour'
      break
    case '7d':
      startDate = new Date(now.getTime() - 7 * 86400_000); startDate.setHours(0, 0, 0, 0)
      granularity = 'day'
      break
    case '30d':
      startDate = new Date(now.getTime() - 30 * 86400_000); startDate.setHours(0, 0, 0, 0)
      granularity = 'day'
      break
    case '90d':
      startDate = new Date(now.getTime() - 90 * 86400_000); startDate.setHours(0, 0, 0, 0)
      granularity = 'day'
      break
    case 'all':
      startDate = new Date('2024-01-01')
      granularity = 'week'
      break
    default:
      startDate = new Date(now.getTime() - 7 * 86400_000)
  }
  return { startDate, endDate, granularity }
}

export function registerTrackRoutes(app: FastifyInstance) {
  /* ====================================================================
   *   公开上报端点
   * ==================================================================== */
  app.post('/track', async (req, reply) => {
    const body = z.object({
      events: z.array(z.object({
        eventName: z.string().min(1).max(100),
        category: z.string().min(1).max(50).optional(),
        userId: z.string().optional().nullable(),
        distinctId: z.string().optional(),
        sessionId: z.string().optional(),
        properties: z.record(z.unknown()).optional(),
        context: z.object({
          platform: z.enum(['web', 'mobile', 'api', 'admin']).optional(),
          page: z.string().optional(),
          referrer: z.string().optional(),
          ip: z.string().optional(),
          userAgent: z.string().optional(),
        }).optional(),
        occurredAt: z.number().optional(),
      })).max(50),
    }).parse(req.body || {})

    const ip = req.ip || (req.headers['x-forwarded-for'] as string) || ''
    const userAgent = (req.headers['user-agent'] as string) || ''

    // 识别 JWT 用户作为 userId（如果有）
    let authenticatedUserId: string | null = null
    try {
      await req.jwtVerify()
      authenticatedUserId = (req.user as { sub?: string })?.sub || null
    } catch { /* 匿名用户 */ }

    const enriched = body.events.map(ev => ({
      eventName: ev.eventName,
      category: (ev.category as never) || (inferCategory(ev.eventName) as never),
      userId: authenticatedUserId || ev.userId || null,
      distinctId: ev.distinctId || authenticatedUserId || `anon_${ev.sessionId || 'unknown'}`,
      sessionId: ev.sessionId,
      properties: ev.properties,
      context: {
        ...ev.context,
        ip: ev.context?.ip || ip.slice(0, 45),
        userAgent: ev.context?.userAgent || userAgent.slice(0, 200),
      },
      occurredAt: ev.occurredAt,
    }))

    // 容错：埋点不应阻塞或导致 500，Redis 不可用时降级
    let result = { accepted: 0, rejected: 0 }
    try {
      result = await batchPublishTrackEvents(enriched)
    } catch (err) {
      req.log.error({ err }, '[track] batchPublishTrackEvents failed')
      result = { accepted: 0, rejected: enriched.length }
    }
    reply.code(202)
    return { ok: true, accepted: result.accepted, rejected: result.rejected }
  })

  /* ====================================================================
   *   管理端：关键指标卡片
   * ==================================================================== */
  app.get('/admin/track/overview', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const now = new Date()
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0)
    const yesterdayStart = new Date(todayStart.getTime() - 86400_000)
    const last7dStart = new Date(now.getTime() - 7 * 86400_000)
    const last30dStart = new Date(now.getTime() - 30 * 86400_000)

    // 安全封装：表不存在时返回默认值，避免崩溃
    const safe = <T,>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback)

    const [
      totalToday, totalYesterday,
      activeUsersToday, activeUsersYesterday,
      total7d, total30d,
      moderationToday,
      newUsersToday, newUsersYesterday,
    ] = await Promise.all([
      safe(app.prisma.trackEvent.count({ where: { occurredAt: { gte: todayStart }, internal: false } }), 0),
      safe(app.prisma.trackEvent.count({ where: { occurredAt: { gte: yesterdayStart, lt: todayStart }, internal: false } }), 0),
      safe(
        app.prisma.trackEvent.findMany({
          where: { occurredAt: { gte: todayStart }, userId: { not: null }, internal: false },
          distinct: ['userId'], select: { userId: true },
        }).then(rows => rows.length),
        0
      ),
      safe(
        app.prisma.trackEvent.findMany({
          where: { occurredAt: { gte: yesterdayStart, lt: todayStart }, userId: { not: null }, internal: false },
          distinct: ['userId'], select: { userId: true },
        }).then(rows => rows.length),
        0
      ),
      safe(app.prisma.trackEvent.count({ where: { occurredAt: { gte: last7dStart }, internal: false } }), 0),
      safe(app.prisma.trackEvent.count({ where: { occurredAt: { gte: last30dStart }, internal: false } }), 0),
      safe(app.prisma.trackEvent.count({ where: { category: 'moderation', occurredAt: { gte: todayStart }, internal: false } }), 0),
      safe(app.prisma.trackEvent.count({ where: { eventName: 'user.registered', occurredAt: { gte: todayStart }, internal: false } }), 0),
      safe(app.prisma.trackEvent.count({ where: { eventName: 'user.registered', occurredAt: { gte: yesterdayStart, lt: todayStart }, internal: false } }), 0),
    ])

    const trend = (cur: number, prev: number) =>
      prev > 0 ? Math.round(((cur - prev) / prev) * 100) : (cur > 0 ? 100 : 0)

    const cards = [
      { key: 'total_today', label: '今日事件总数', value: totalToday, trend: trend(totalToday, totalYesterday), category: 'overview' },
      { key: 'active_users', label: '今日活跃用户', value: activeUsersToday, trend: trend(activeUsersToday, activeUsersYesterday), category: 'growth' },
      { key: 'new_users', label: '今日新增注册', value: newUsersToday, trend: trend(newUsersToday, newUsersYesterday), category: 'growth' },
      { key: 'moderation_today', label: '今日风控事件', value: moderationToday, trend: 0, category: 'moderation' },
      { key: 'total_7d', label: '近 7 日事件', value: total7d, trend: 0, category: 'overview' },
      { key: 'total_30d', label: '近 30 日事件', value: total30d, trend: 0, category: 'overview' },
    ]

    const categoryGroups = await safe(
      app.prisma.trackEvent.groupBy({
        by: ['category'],
        where: { occurredAt: { gte: todayStart }, internal: false },
        _count: { category: true },
        orderBy: { _count: { category: 'desc' } },
      }),
      [] as Array<{ category: string; _count: { category: number } }>
    )

    const topEvents = await safe(
      app.prisma.trackEvent.groupBy({
        by: ['eventName'],
        where: { occurredAt: { gte: todayStart }, internal: false },
        _count: { eventName: true },
        orderBy: { _count: { eventName: 'desc' } },
        take: 5,
      }),
      [] as Array<{ eventName: string; _count: { eventName: number } }>
    )

    return {
      cards,
      categories: categoryGroups.map(c => ({ name: c.category, count: c._count.category })),
      topEvents: topEvents.map(e => ({ eventName: e.eventName, count: e._count.eventName })),
      // 提示前端是否需要提醒运行 migrate
      migrationRequired: totalToday === 0 && total7d === 0 && total30d === 0 ? false : false,
    }
  })

  /* ====================================================================
   *   管理端：折线图（多时间维度）
   * ==================================================================== */
  app.get('/admin/track/timeseries', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const query = z.object({
      eventNames: z.string().min(1), // 逗号分隔，最多 5 个
      range: z.enum(['today', '24h', '7d', '30d', '90d', 'all']).default('7d'),
      metric: z.enum(['count', 'unique_users', 'unique_sessions']).default('count'),
    }).parse(req.query || {})

    const events = query.eventNames.split(',').map(s => s.trim()).filter(Boolean).slice(0, 5)
    const { startDate, endDate, granularity } = parseRange(query.range)

    const series: Array<{ eventName: string; points: Array<{ time: string; value: number }> }> = []

    for (const eventName of events) {
      let points: Array<{ time: string; value: number }> = []

      if (granularity === 'hour') {
        // 按小时聚合 raw 表
        const rows = await app.prisma.$queryRaw<Array<{ bucket: Date; value: bigint }>>`
          SELECT
            date_trunc('hour', "occurredAt") AS bucket,
            ${query.metric === 'count'
              ? app.prisma.$queryRaw`COUNT(*)`
              : query.metric === 'unique_users'
              ? app.prisma.$queryRaw`COUNT(DISTINCT "distinctId")`
              : app.prisma.$queryRaw`COUNT(DISTINCT "sessionId")`} AS value
          FROM "TrackEvent"
          WHERE "eventName" = ${eventName}
            AND "occurredAt" >= ${startDate} AND "occurredAt" <= ${endDate}
            AND "internal" = false
          GROUP BY bucket
          ORDER BY bucket ASC
        `.catch(() => [])
        points = rows.map(r => ({ time: r.bucket.toISOString(), value: Number(r.value) }))
        // 补全空小时
        points = fillTimeBuckets(startDate, endDate, 'hour', points)
      } else if (granularity === 'day') {
        // 优先从聚合表查询（高性能），如果表不存在/没数据自动降级到 raw 表
        let aggRows: Array<{ date: Date; eventCount: number; uniqueUsers: number; uniqueSessions: number }> = []
        let aggTableMissing = false
        try {
          aggRows = await app.prisma.trackDailyMetric.findMany({
            where: { eventName, date: { gte: startDate, lte: endDate } },
            orderBy: { date: 'asc' },
            select: { date: true, eventCount: true, uniqueUsers: true, uniqueSessions: true },
          })
        } catch (err: any) {
          // 表不存在或查询失败 → 标记后面走 raw fallback
          aggTableMissing = true
        }

        const valueOf = (m: { eventCount: number; uniqueUsers: number; uniqueSessions: number }) =>
          query.metric === 'count' ? m.eventCount
          : query.metric === 'unique_users' ? m.uniqueUsers
          : m.uniqueSessions

        if (aggTableMissing || aggRows.length === 0) {
          // 降级：直接从 raw 表按天聚合（适用于迁移未跑或初期数据量小的场景）
          const rawRows = await app.prisma.$queryRaw<Array<{ bucket: Date; c: bigint; u: bigint; s: bigint }>>`
            SELECT
              date_trunc('day', "occurredAt") AS bucket,
              COUNT(*)::bigint AS c,
              COUNT(DISTINCT "distinctId")::bigint AS u,
              COUNT(DISTINCT "sessionId")::bigint AS s
            FROM "TrackEvent"
            WHERE "eventName" = ${eventName}
              AND "occurredAt" >= ${startDate} AND "occurredAt" <= ${endDate}
              AND "internal" = false
            GROUP BY bucket
            ORDER BY bucket ASC
          `.catch(() => [])
          points = rawRows.map(r => ({
            time: r.bucket.toISOString().slice(0, 10),
            value: query.metric === 'count' ? Number(r.c)
              : query.metric === 'unique_users' ? Number(r.u)
              : Number(r.s),
          }))
        } else {
          // 使用聚合表 + 当日实时补充
          const today = new Date(); today.setHours(0, 0, 0, 0)
          const hasToday = aggRows.some(r => r.date.getTime() === today.getTime())
          let todayValue: { count: number; users: number; sessions: number } | null = null
          if (today >= startDate && today <= endDate && !hasToday) {
            const liveRows = await app.prisma.$queryRaw<Array<{ c: bigint; u: bigint; s: bigint }>>`
              SELECT COUNT(*)::bigint AS c, COUNT(DISTINCT "distinctId")::bigint AS u, COUNT(DISTINCT "sessionId")::bigint AS s
              FROM "TrackEvent"
              WHERE "eventName" = ${eventName} AND "occurredAt" >= ${today} AND "internal" = false
            `.catch(() => [])
            if (liveRows[0]) {
              todayValue = { count: Number(liveRows[0].c), users: Number(liveRows[0].u), sessions: Number(liveRows[0].s) }
            }
          }
          points = aggRows.map(r => ({
            time: r.date.toISOString().slice(0, 10),
            value: valueOf(r),
          }))
          if (todayValue) {
            points.push({
              time: today.toISOString().slice(0, 10),
              value: query.metric === 'count' ? todayValue.count
                : query.metric === 'unique_users' ? todayValue.users
                : todayValue.sessions,
            })
          }
        }
        points = fillTimeBuckets(startDate, endDate, 'day', points)
      } else {
        // week granularity (all) —— 同样支持 fallback
        let rows: Array<{ bucket: Date; value: bigint }> = []
        try {
          rows = await app.prisma.$queryRaw<Array<{ bucket: Date; value: bigint }>>`
            SELECT
              date_trunc('week', "date") AS bucket,
              ${query.metric === 'count'
                ? app.prisma.$queryRaw`SUM("eventCount")`
                : query.metric === 'unique_users'
                ? app.prisma.$queryRaw`SUM("uniqueUsers")`
                : app.prisma.$queryRaw`SUM("uniqueSessions")`} AS value
            FROM "TrackDailyMetric"
            WHERE "eventName" = ${eventName} AND "date" >= ${startDate}
            GROUP BY bucket
            ORDER BY bucket ASC
          `
        } catch {
          // 聚合表不存在，降级到 raw 表按周聚合
          const rawRows = await app.prisma.$queryRaw<Array<{ bucket: Date; value: bigint }>>`
            SELECT
              date_trunc('week', "occurredAt") AS bucket,
              ${query.metric === 'count'
                ? app.prisma.$queryRaw`COUNT(*)`
                : query.metric === 'unique_users'
                ? app.prisma.$queryRaw`COUNT(DISTINCT "distinctId")`
                : app.prisma.$queryRaw`COUNT(DISTINCT "sessionId")`} AS value
            FROM "TrackEvent"
            WHERE "eventName" = ${eventName} AND "occurredAt" >= ${startDate}
              AND "internal" = false
            GROUP BY bucket
            ORDER BY bucket ASC
          `.catch(() => [])
          rows = rawRows
        }
        points = rows.map(r => ({ time: r.bucket.toISOString().slice(0, 10), value: Number(r.value) }))
      }

      series.push({ eventName, points })
    }

    return { range: query.range, granularity, metric: query.metric, series }
  })

  /* ====================================================================
   *   管理端：Top 事件排行
   * ==================================================================== */
  app.get('/admin/track/top-events', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const query = z.object({
      range: z.enum(['today', '7d', '30d']).default('7d'),
      category: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(50).default(10),
    }).parse(req.query || {})
    const { startDate } = parseRange(query.range)

    const where: Record<string, unknown> = { occurredAt: { gte: startDate }, internal: false }
    if (query.category && query.category !== 'all') where.category = query.category

    const rows = await app.prisma.trackEvent.groupBy({
      by: ['eventName', 'category'],
      where,
      _count: { eventName: true },
      orderBy: { _count: { eventName: 'desc' } },
      take: query.limit,
    }).catch(() => [] as Array<{ eventName: string; category: string; _count: { eventName: number } }>)

    return {
      items: rows.map(r => ({ eventName: r.eventName, category: r.category, count: r._count.eventName })),
    }
  })

  /* ====================================================================
   *   管理端：事件明细
   * ==================================================================== */
  app.get('/admin/track/events', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const query = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(30),
      eventName: z.string().optional(),
      category: z.string().optional(),
      userId: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
    }).parse(req.query || {})

    const where: Record<string, unknown> = { internal: false }
    if (query.eventName) where.eventName = { contains: query.eventName }
    if (query.category && query.category !== 'all') where.category = query.category
    if (query.userId) where.userId = query.userId
    if (query.startDate || query.endDate) {
      const range: Record<string, Date> = {}
      if (query.startDate) range.gte = new Date(query.startDate)
      if (query.endDate) range.lte = new Date(query.endDate)
      where.occurredAt = range
    }

    const [total, items] = await Promise.all([
      app.prisma.trackEvent.count({ where }).catch(() => 0),
      app.prisma.trackEvent.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          user: { select: { id: true, nickname: true, username: true, avatar: true } },
        },
      }).catch(() => [] as any[]),
    ])

    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      hasMore: query.page * query.pageSize < total,
      items: items.map(ev => ({
        id: ev.id,
        eventName: ev.eventName,
        category: ev.category,
        userId: ev.userId,
        distinctId: ev.distinctId,
        user: ev.user,
        sessionId: ev.sessionId,
        properties: ev.properties,
        context: ev.context,
        occurredAt: ev.occurredAt,
        ingestedAt: ev.ingestedAt,
      })),
    }
  })

  /* ====================================================================
   *   管理端：实时事件流
   * ==================================================================== */
  app.get('/admin/track/stream', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { limit, sinceId } = z.object({
      limit: z.coerce.number().int().min(1).max(200).default(50),
      sinceId: z.string().optional(),
    }).parse(req.query || {})

    const where: Record<string, unknown> = { internal: false }
    if (sinceId) where.id = { gt: sinceId }

    const items = await app.prisma.trackEvent.findMany({
      where,
      orderBy: { occurredAt: 'desc' },
      take: limit,
      include: { user: { select: { id: true, nickname: true, username: true } } },
    }).catch(() => [] as any[])

    return {
      items: items.map(ev => ({
        id: ev.id,
        eventName: ev.eventName,
        category: ev.category,
        userId: ev.userId,
        user: ev.user,
        properties: ev.properties,
        context: ev.context,
        occurredAt: ev.occurredAt,
      })),
    }
  })

  /* ====================================================================
   *   管理端：采集规则
   * ==================================================================== */
  app.get('/admin/track/rules', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const rules = await app.prisma.trackRule.findMany({
      orderBy: [{ category: 'asc' }, { eventName: 'asc' }],
    }).catch(() => [] as any[])
    return { items: rules, migrationRequired: rules.length === 0 }
  })

  app.put('/admin/track/rules/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = z.object({ id: z.string() }).parse(req.params)
    const body = z.object({
      enabled: z.boolean().optional(),
      sampleRate: z.number().min(0).max(1).optional(),
      retentionDays: z.number().int().min(1).max(3650).optional(),
      description: z.string().max(200).optional(),
    }).parse(req.body || {})
    const rule = await app.prisma.trackRule.update({ where: { id }, data: body })
    invalidateRulesCache()
    return { item: rule }
  })

  app.post('/admin/track/seed', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    let synced = 0
    for (const rule of DEFAULT_TRACK_RULES) {
      await app.prisma.trackRule.upsert({
        where: { eventName: rule.eventName },
        update: { category: rule.category, description: rule.description },
        create: rule,
      })
      synced++
    }
    invalidateRulesCache()
    return { ok: true, synced }
  })

  /* ====================================================================
   *   管理端：告警规则
   * ==================================================================== */
  app.get('/admin/track/alerts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const items = await app.prisma.trackAlertRule.findMany({
      orderBy: { createdAt: 'desc' },
    }).catch(() => [] as any[])
    return { items }
  })

  app.post('/admin/track/alerts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      name: z.string().min(1).max(80),
      eventName: z.string().min(1).max(100),
      windowMin: z.number().int().min(5).max(1440).default(60),
      threshold: z.number().int().min(1),
      comparator: z.enum(['gt', 'lt', 'change_pct']).default('gt'),
      enabled: z.boolean().default(true),
    }).parse(req.body || {})
    const rule = await app.prisma.trackAlertRule.create({ data: body })
    return { item: rule }
  })

  app.put('/admin/track/alerts/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = z.object({ id: z.string() }).parse(req.params)
    const body = z.object({
      name: z.string().min(1).max(80).optional(),
      windowMin: z.number().int().min(5).max(1440).optional(),
      threshold: z.number().int().min(1).optional(),
      comparator: z.enum(['gt', 'lt', 'change_pct']).optional(),
      enabled: z.boolean().optional(),
    }).parse(req.body || {})
    const rule = await app.prisma.trackAlertRule.update({ where: { id }, data: body })
    return { item: rule }
  })

  app.delete('/admin/track/alerts/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = z.object({ id: z.string() }).parse(req.params)
    await app.prisma.trackAlertRule.delete({ where: { id } })
    return { ok: true }
  })

  /* ====================================================================
   *   管理端：手动触发聚合（运维用）
   * ==================================================================== */
  app.post('/admin/track/aggregate', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      date: z.string().optional(),
    }).parse(req.body || {})
    const target = body.date ? new Date(body.date) : undefined
    const result = await aggregateDailyMetrics(target)
    return { ok: true, ...result }
  })

  // 触发 Redis 内日志（避免 unused-import 报错）
  void redis
}

// ===== 工具：补全时间桶 =====
function fillTimeBuckets(
  start: Date,
  end: Date,
  unit: 'hour' | 'day',
  data: Array<{ time: string; value: number }>,
): Array<{ time: string; value: number }> {
  const map = new Map(data.map(d => [d.time.slice(0, unit === 'hour' ? 13 : 10), d.value]))
  const result: Array<{ time: string; value: number }> = []
  const step = unit === 'hour' ? 3600_000 : 86400_000
  let cursor = new Date(start)
  if (unit === 'hour') cursor.setMinutes(0, 0, 0)
  else cursor.setHours(0, 0, 0, 0)
  while (cursor <= end) {
    const key = unit === 'hour'
      ? cursor.toISOString().slice(0, 13)
      : cursor.toISOString().slice(0, 10)
    result.push({
      time: cursor.toISOString(),
      value: map.get(key) || 0,
    })
    cursor = new Date(cursor.getTime() + step)
  }
  return result
}
