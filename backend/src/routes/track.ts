import type { FastifyInstance } from 'fastify'

/**
 * 社区埋点路由
 * POST /track         — 前端 SDK 批量上报事件（公开，无需认证）
 * GET  /admin/track/overview  — 管理后台：事件总览
 * GET  /admin/track/events    — 管理后台：事件明细查询
 * GET  /admin/track/rules     — 管理后台：埋点规则列表
 * PUT  /admin/track/rules/:id — 管理后台：更新埋点规则
 * GET  /admin/track/stream    — 管理后台：实时事件流
 * POST /admin/track/seed      — 管理后台：初始化默认规则
 */

import { z } from 'zod'
import {
  batchPublishTrackEvents,
  DEFAULT_TRACK_RULES,
  invalidateRulesCache,
} from '../services/community-events.js'
import { redis } from '../db/redis.js'

function requireAdmin(app: FastifyInstance, user: { role?: string } | null | undefined) {
  if (!['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())) {
    throw app.httpErrors.forbidden('仅管理员可访问')
  }
}

export function registerTrackRoutes(app: FastifyInstance) {
  /* ===== 公开上报端点（前端 SDK 调用） ===== */
  app.post('/track', async (req, reply) => {
    const body = z.object({
      events: z.array(z.object({
        eventName: z.string().min(1).max(100),
        category: z.string().min(1).max(50).optional(),
        userId: z.string().optional().nullable(),
        sessionId: z.string().optional(),
        properties: z.record(z.unknown()).optional(),
        context: z.object({
          platform: z.enum(['web', 'mobile', 'api']).optional(),
          page: z.string().optional(),
          referrer: z.string().optional(),
          ip: z.string().optional(),
          userAgent: z.string().optional(),
        }).optional(),
        triggeredAt: z.number().optional(),
      })).max(50),
    }).parse(req.body || {})

    // 注入服务端上下文
    const ip = req.ip || req.headers['x-forwarded-for'] as string || ''
    const userAgent = req.headers['user-agent'] || ''
    const enriched = body.events.map(ev => ({
      ...ev,
      category: ev.category || inferCategory(ev.eventName),
      context: {
        ...ev.context,
        ip: ev.context?.ip || ip.slice(0, 45),
        userAgent: ev.context?.userAgent || userAgent.slice(0, 200),
      },
    }))

    const result = await batchPublishTrackEvents(enriched)
    reply.code(202)
    return { ok: true, accepted: result.accepted }
  })

  /* ===== 管理后台：事件总览 ===== */
  app.get('/admin/track/overview', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const now = new Date()
    const todayStart = new Date(now)
    todayStart.setHours(0, 0, 0, 0)

    // 今日总事件数
    const totalToday = await app.prisma.trackEvent.count({
      where: { createdAt: { gte: todayStart } },
    })

    // 今日活跃用户数
    const activeUsersResult = await app.prisma.trackEvent.groupBy({
      by: ['userId'],
      where: { createdAt: { gte: todayStart }, userId: { not: null } },
      _count: true,
    })
    const activeUsersToday = activeUsersResult.length

    // 今日最高频事件
    const topEventResult = await app.prisma.trackEvent.groupBy({
      by: ['eventName'],
      where: { createdAt: { gte: todayStart } },
      _count: { eventName: true },
      orderBy: { _count: { eventName: 'desc' } },
      take: 1,
    })
    const topEvent = topEventResult[0]?.eventName || '-'

    // 按分类统计（今日）
    const categoryResult = await app.prisma.trackEvent.groupBy({
      by: ['category'],
      where: { createdAt: { gte: todayStart } },
      _count: { category: true },
      orderBy: { _count: { category: 'desc' } },
    })

    // 昨日同分类数据（用于计算趋势）
    const yesterdayStart = new Date(todayStart)
    yesterdayStart.setDate(yesterdayStart.getDate() - 1)
    const yesterdayCategoryResult = await app.prisma.trackEvent.groupBy({
      by: ['category'],
      where: { createdAt: { gte: yesterdayStart, lt: todayStart } },
      _count: { category: true },
    })
    const yesterdayMap = new Map(yesterdayCategoryResult.map(r => [r.category, r._count.category]))

    const categories = categoryResult.map(r => {
      const today = r._count.category
      const yesterday = yesterdayMap.get(r.category) || 0
      const trend = yesterday > 0 ? Math.round(((today - yesterday) / yesterday) * 100) : 100
      return { name: r.category, count: today, trend }
    })

    // 近 24 小时逐小时统计（从 Redis 计数器读取）
    const recentHours: Array<{ hour: string; count: number }> = []
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 3600000)
      const hourKey = `kpbl:track:count:${d.toISOString().slice(0, 13)}`
      const val = await redis.get(hourKey).catch(() => null)
      recentHours.push({
        hour: `${String(d.getHours()).padStart(2, '0')}:00`,
        count: parseInt(val || '0', 10),
      })
    }

    // 异常事件数（近 24 小时内 moderation 类事件）
    const anomalyCount = await app.prisma.trackEvent.count({
      where: {
        category: 'moderation',
        createdAt: { gte: new Date(now.getTime() - 86400000) },
      },
    })

    return {
      totalToday,
      activeUsersToday,
      topEvent,
      anomalyCount,
      categories,
      recentHours,
    }
  })

  /* ===== 管理后台：事件明细查询 ===== */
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

    const where: any = {}
    if (query.eventName) where.eventName = { contains: query.eventName }
    if (query.category && query.category !== 'all') where.category = query.category
    if (query.userId) where.userId = query.userId
    if (query.startDate || query.endDate) {
      where.createdAt = {}
      if (query.startDate) where.createdAt.gte = new Date(query.startDate)
      if (query.endDate) where.createdAt.lte = new Date(query.endDate)
    }

    const [total, items] = await Promise.all([
      app.prisma.trackEvent.count({ where }),
      app.prisma.trackEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          user: { select: { id: true, nickname: true, username: true, avatar: true } },
        },
      }),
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
        user: ev.user ? {
          id: ev.user.id,
          nickname: ev.user.nickname,
          username: ev.user.username,
          avatar: ev.user.avatar,
        } : null,
        sessionId: ev.sessionId,
        properties: ev.properties,
        context: ev.context,
        createdAt: ev.createdAt,
      })),
    }
  })

  /* ===== 管理后台：埋点规则列表 ===== */
  app.get('/admin/track/rules', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const rules = await app.prisma.trackRule.findMany({
      orderBy: [{ category: 'asc' }, { eventName: 'asc' }],
    })
    return { items: rules }
  })

  /* ===== 管理后台：更新埋点规则 ===== */
  app.put('/admin/track/rules/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = z.object({ id: z.string() }).parse(req.params)
    const body = z.object({
      enabled: z.boolean().optional(),
      sampleRate: z.number().min(0).max(1).optional(),
      retentionDays: z.number().int().min(1).max(3650).optional(),
    }).parse(req.body || {})

    const rule = await app.prisma.trackRule.update({
      where: { id },
      data: body,
    })
    invalidateRulesCache()
    return { item: rule }
  })

  /* ===== 管理后台：实时事件流（最近 N 条） ===== */
  app.get('/admin/track/stream', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { limit } = z.object({
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }).parse(req.query || {})

    const items = await app.prisma.trackEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        user: { select: { id: true, nickname: true, username: true } },
      },
    })

    return {
      items: items.map(ev => ({
        id: ev.id,
        eventName: ev.eventName,
        category: ev.category,
        userId: ev.userId,
        user: ev.user ? { id: ev.user.id, nickname: ev.user.nickname, username: ev.user.username } : null,
        properties: ev.properties,
        context: ev.context,
        createdAt: ev.createdAt,
      })),
    }
  })

  /* ===== 管理后台：初始化/同步默认规则 ===== */
  app.post('/admin/track/seed', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    let created = 0
    for (const rule of DEFAULT_TRACK_RULES) {
      await app.prisma.trackRule.upsert({
        where: { eventName: rule.eventName },
        update: {}, // 已存在不覆盖
        create: rule,
      })
      created++
    }
    invalidateRulesCache()
    return { ok: true, synced: created }
  })
}

// ===== 工具函数 =====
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
