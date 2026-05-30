/**
 * 专栏路由模块
 * 模块职责：付费专栏的浏览、增删改、订阅与内容聚合
 * 主要端点分类：
 *   - 专栏 CRUD：/columns、/columns/:id
 *   - 订阅与权限：/columns/:id/subscribe
 *   - 内容聚合：/columns/:id/contents、/columns/mine
 * 涉及表/服务：Column、ColumnSubscription、ColumnSubscriptionPayout；services/column-subscription-settlement
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publishGlobalRealtimeEvent } from './ws.js'
import {
  resolveSubscriptionPlans,
  pickSubscriptionPlan,
  purchaseColumnSubscription,
  releaseDueColumnPayouts,
  checkColumnAccess,
} from '../services/column-subscription-settlement.js'

// 订阅方案：作者可自定义多个；价格保留 2 位小数
const SubscriptionPlanSchema = z.object({
  months: z.number().int().min(1).max(60),
  price: z.number().min(0).max(99999).multipleOf(0.01),
  label: z.string().max(30).optional(),
  discountTip: z.string().max(60).optional(),
})

const CreateColumn = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  cover: z.string().url().optional().nullable(),
  pricing: z.enum(['free', 'paid', 'mixed']).default('free'),
  price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
  // 作者自定义订阅方案；pricing=paid|mixed 时建议提供，否则回退为单一月度方案
  subscriptionPlans: z.array(SubscriptionPlanSchema).max(8).optional(),
  frequency: z.string().max(100).optional(),
  tags: z.array(z.string()).max(20).default([]),
})

export function registerColumnRoutes(app: FastifyInstance) {

  // ── 专栏列表 ──────────────────────────────────────────────────────────────
  app.get('/columns', async (req) => {
    const q = z.object({
      page: z.coerce.number().min(1).default(1),
      pageSize: z.coerce.number().min(1).max(50).default(20),
      author: z.string().optional(),
    }).parse(req.query)

    // 先审后发：只展示审核通过且状态为 active 的专栏
    const where: any = { status: 'active', reviewStatus: 'approved' }
    if (q.author) where.authorId = q.author

    const [total, items] = await Promise.all([
      app.prisma.column.count({ where }),
      app.prisma.column.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: { select: { id: true, nickname: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((col) => ({
        id: col.id,
        title: col.title,
        description: col.description,
        cover: col.cover,
        pricing: col.pricing,
        price: Number(col.price),
        subscriptionPlans: resolveSubscriptionPlans((col as any).subscriptionPlans, Number(col.price)),
        frequency: col.frequency,
        subscribersCount: col.subscribersCount,
        postsCount: col.postsCount,
        status: col.status,
        createdAt: col.createdAt,
        updatedAt: col.updatedAt,
        author: col.author ? { id: col.author.id, name: col.author.nickname, avatar: col.author.avatar } : undefined,
      })),
    }
  })

  // ── 专栏详情 ──────────────────────────────────────────────────────────────────
  app.get('/columns/:id', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findUnique({
      where: { id },
      include: { author: { select: { id: true, nickname: true, avatar: true } } },
    })
    if (!col) throw app.httpErrors.notFound()
    // 先审后发：非作者本人访问未审核通过的专栏时返回 404
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === col.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview && col.reviewStatus !== 'approved') {
      throw app.httpErrors.notFound()
    }
    const dto: any = {
      id: col.id,
      title: col.title,
      description: col.description,
      cover: col.cover,
      pricing: col.pricing,
      price: Number(col.price),
      subscriptionPlans: resolveSubscriptionPlans((col as any).subscriptionPlans, Number(col.price)),
      frequency: col.frequency,
      subscribersCount: col.subscribersCount,
      postsCount: col.postsCount,
      status: col.status,
      createdAt: col.createdAt,
      updatedAt: col.updatedAt,
      author: col.author ? { id: col.author.id, name: col.author.nickname, avatar: col.author.avatar } : undefined,
    }

    // 当前用户的订阅状态（已订阅 / 过期 / 未订阅）
    if (req.user?.sub) {
      const access = await checkColumnAccess(app.prisma, {
        columnId: col.id,
        pricing: col.pricing,
        authorId: col.authorId,
        viewerId: req.user.sub,
        viewerRole: (req.user as any)?.role,
      })
      dto.viewerAccess = {
        hasAccess: access.hasAccess,
        reason: access.reason,
        subscription: access.subscription ? {
          id: access.subscription.id,
          expiresAt: access.subscription.expiresAt,
          lastPaidAt: access.subscription.lastPaidAt,
        } : null,
      }
    } else {
      dto.viewerAccess = { hasAccess: col.pricing === 'free', reason: col.pricing === 'free' ? 'free' : 'anonymous', subscription: null }
    }

    // 为作者本人附加审核状态和原因
    if (isOwner) {
      dto.reviewStatus = (col as any).reviewStatus || 'pending'
      dto.reviewNote = (col as any).reviewNote || null
    }
    return dto
  })

  // ── 创建专栏 ──────────────────────────────────────────────────────────────────
  app.post('/columns', { preHandler: app.authenticate }, async (req) => {
    const body = CreateColumn.parse(req.body)
    // 付费专栏必须显式提供或回退到「price 作为单月价」；保存时直接持久化作者方案
    const plans = body.pricing !== 'free' ? resolveSubscriptionPlans(body.subscriptionPlans, body.price) : []
    if (body.pricing !== 'free' && plans.length === 0) {
      throw app.httpErrors.badRequest('付费专栏必须提供 subscriptionPlans 或 price > 0')
    }
    const col = await app.prisma.column.create({
      data: {
        authorId: req.user!.sub,
        title: body.title,
        description: body.description || null,
        cover: body.cover || null,
        pricing: body.pricing,
        price: body.price,
        subscriptionPlans: plans.length ? (plans as any) : undefined,
        frequency: body.frequency || null,
        reviewStatus: 'pending',  // 先审后发：新专栏默认待审核
      } as any,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'column', contentId: col.id, title: body.title, authorId: req.user!.sub, ts: Date.now() })
    return { id: col.id, status: col.status, reviewStatus: 'pending', message: '专栏已创建，等待管理员审核后将在社区展示' }
  })

  // ── 更新专栏 ──────────────────────────────────────────────────────────────
  app.patch('/columns/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = CreateColumn.partial().parse(req.body)
    const col = await app.prisma.column.findFirst({ where: { id, authorId: req.user!.sub } })
    if (!col) throw app.httpErrors.notFound()
    // 如果 pricing/price/plans 中任何一项发生变化，重新解析 plans
    let nextPlans: ReturnType<typeof resolveSubscriptionPlans> | undefined
    if (body.subscriptionPlans !== undefined || body.pricing !== undefined || body.price !== undefined) {
      const effectivePricing = body.pricing ?? col.pricing
      const effectivePrice = body.price ?? Number(col.price)
      if (effectivePricing !== 'free') {
        nextPlans = resolveSubscriptionPlans(body.subscriptionPlans ?? (col as any).subscriptionPlans, effectivePrice)
        if (!nextPlans.length) throw app.httpErrors.badRequest('付费专栏必须提供有效的订阅方案')
      } else {
        nextPlans = []
      }
    }
    const updated = await app.prisma.column.update({
      where: { id },
      data: {
        title: body.title,
        description: body.description,
        cover: body.cover,
        pricing: body.pricing,
        price: body.price,
        ...(nextPlans !== undefined ? { subscriptionPlans: nextPlans.length ? (nextPlans as any) : null } : {}),
        frequency: body.frequency,
        reviewStatus: 'pending',  // 修改后重新进入审核
        reviewNote: null,
      } as any,
    })
    return { id: updated.id, status: updated.status, reviewStatus: 'pending', message: '专栏已修改，等待管理员重新审核' }
  })

  // ── 删除专栏 ──────────────────────────────────────────────────────────────
  app.delete('/columns/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findFirst({ where: { id, authorId: req.user!.sub } })
    if (!col) throw app.httpErrors.notFound()
    await app.prisma.column.update({ where: { id }, data: { status: 'archived' } })
    return { ok: true }
  })

  // ── 订阅专栏 ──────────────────────────────────────────────────────────────
  // 免费专栏：toggle（再次 POST 取消订阅）
  // 付费专栏：必须提供 months 或 planIndex；从买家钱包扣款，作者收入冻结 7 天后释放
  //          付费订阅一经发生不允许提前退订（按业务策略，仅可等到期或不续费）
  app.post('/columns/:id/subscribe', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      months: z.number().int().min(1).max(60).optional(),
      planIndex: z.number().int().min(0).max(7).optional(),
    }).parse(req.body || {})

    const col = await app.prisma.column.findUnique({ where: { id } })
    if (!col) throw app.httpErrors.notFound()
    if (col.authorId === req.user!.sub) throw app.httpErrors.badRequest('不能订阅自己的专栏')
    if (col.status !== 'active' || col.reviewStatus !== 'approved') {
      throw app.httpErrors.badRequest('该专栏暂未上线')
    }

    // ── 免费专栏：保留 toggle 语义 ──────────────────────
    if (col.pricing === 'free') {
      const existing = await app.prisma.columnSubscription.findUnique({
        where: { columnId_userId: { columnId: id, userId: req.user!.sub } },
      })
      if (existing) {
        await app.prisma.$transaction([
          app.prisma.columnSubscription.delete({ where: { id: existing.id } }),
          app.prisma.column.update({ where: { id }, data: { subscribersCount: { decrement: 1 } } }),
        ])
        return { subscribed: false, pricing: 'free' }
      }
      await app.prisma.$transaction([
        app.prisma.columnSubscription.create({ data: { columnId: id, userId: req.user!.sub } }),
        app.prisma.column.update({ where: { id }, data: { subscribersCount: { increment: 1 } } }),
      ])
      return { subscribed: true, pricing: 'free' }
    }

    // ── 付费专栏：必须选择方案 ──────────────────────────
    const plans = resolveSubscriptionPlans((col as any).subscriptionPlans, Number(col.price))
    let plan
    try {
      plan = pickSubscriptionPlan(plans, body)
    } catch (e: any) {
      throw app.httpErrors.badRequest(e?.message || '请选择有效的订阅方案')
    }

    let result
    try {
      result = await app.prisma.$transaction(async (tx) => {
        // 顺手释放当前用户名下其它已到期的付费冻结，避免脏数据
        await releaseDueColumnPayouts(tx, { sellerId: col.authorId, limit: 20 }).catch(() => undefined)
        return purchaseColumnSubscription(tx, {
          columnId: col.id,
          columnTitle: col.title,
          sellerId: col.authorId,
          buyerId: req.user!.sub,
          plan,
        })
      })
    } catch (e: any) {
      if (e?.code === 'INSUFFICIENT_BALANCE') throw app.httpErrors.badRequest(e.message)
      throw e
    }

    // 通知作者
    await app.prisma.notification.create({
      data: {
        userId: col.authorId,
        type: 'SYSTEM' as any,
        title: '新付费订阅 💰',
        body: `《${col.title}》新增 ${plan.months} 个月付费订阅，收入 ¥${result.amount.toFixed(2)}（冻结 7 天后可提现）`,
        refUrl: `/columns/${col.id}`,
        metadata: { columnId: col.id, subscriptionId: result.subscriptionId, amount: result.amount, months: plan.months } as any,
      },
    }).catch(() => undefined)

    return {
      subscribed: true,
      pricing: col.pricing,
      subscriptionId: result.subscriptionId,
      expiresAt: result.expiresAt,
      amount: result.amount,
      months: plan.months,
      isNewSubscription: result.isNewSubscription,
      message: `订阅成功，有效期至 ${result.expiresAt.toISOString().slice(0, 10)}`,
    }
  })

  // ── 主动退订（仅免费专栏；付费专栏由业务策略禁止提前退订）──────────
  app.delete('/columns/:id/subscribe', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findUnique({ where: { id } })
    if (!col) throw app.httpErrors.notFound()
    if (col.pricing !== 'free') {
      throw app.httpErrors.badRequest('付费订阅不允许提前退订，请等待订阅自然到期')
    }
    const existing = await app.prisma.columnSubscription.findUnique({
      where: { columnId_userId: { columnId: id, userId: req.user!.sub } },
    })
    if (!existing) return { subscribed: false }
    await app.prisma.$transaction([
      app.prisma.columnSubscription.delete({ where: { id: existing.id } }),
      app.prisma.column.update({ where: { id }, data: { subscribersCount: { decrement: 1 } } }),
    ])
    return { subscribed: false }
  })

  // ── 专栏内容列表（帖子 + 视频） ────────────────────────────────────────
  app.get('/columns/:id/contents', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findUnique({ where: { id } })
    if (!col) throw app.httpErrors.notFound()

    const isOwner = req.user?.sub === col.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'

    // 付费访问判定：作者/管理员/免费/已订阅 → hasAccess；其余 → locked
    const access = await checkColumnAccess(app.prisma, {
      columnId: col.id,
      pricing: col.pricing,
      authorId: col.authorId,
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })
    const locked = !access.hasAccess && !isPreview

    // 非作者本人只能看到审核通过 + 公开 + 未删除的帖子；作者本人/预览可看全部
    const postWhere: any = { category: `column:${id}`, deletedAt: null }
    if (!isOwner && !isPreview) {
      postWhere.visibility = 'PUBLIC'
      postWhere.reviewStatus = 'approved'
    }

    // 视频：通过 Video.columnId 关联；同样按可见性过滤
    const videoWhere: any = { columnId: id }
    if (!isOwner && !isPreview) {
      videoWhere.publishedAt = { not: null }
    }

    const [posts, videos] = await Promise.all([
      app.prisma.post.findMany({
        where: postWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, title: true, cover: true, createdAt: true, type: true, reviewStatus: true, visibility: true }
      }).catch(() => [] as any[]),
      app.prisma.video.findMany({
        where: videoWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, title: true, cover: true, createdAt: true, publishedAt: true }
      }).catch(() => [] as any[])
    ])

    // 非作者本人/非预览：视频还要通过 searchProjection PUBLIC 校验，与 /videos 列表保持一致
    let visibleVideoIds = new Set<string>(videos.map((v: any) => v.id))
    if (!isOwner && !isPreview && videos.length) {
      const approved = await app.prisma.searchProjection.findMany({
        where: { sourceType: 'video', sourceId: { in: videos.map((v: any) => v.id) }, visibility: 'PUBLIC' },
        select: { sourceId: true }
      }).catch(() => [] as Array<{ sourceId: string }>)
      visibleVideoIds = new Set(approved.map((a) => a.sourceId))
    }

    return {
      access: {
        hasAccess: access.hasAccess,
        reason: access.reason,
        pricing: col.pricing,
        price: Number(col.price),
        subscriptionPlans: resolveSubscriptionPlans((col as any).subscriptionPlans, Number(col.price)),
        subscription: access.subscription ? {
          id: access.subscription.id,
          expiresAt: access.subscription.expiresAt,
          lastPaidAt: access.subscription.lastPaidAt,
        } : null,
      },
      items: [
        ...posts.map((p: any) => ({
          id: p.id,
          title: p.title,
          cover: p.cover,
          createdAt: p.createdAt,
          kind: 'post',
          locked,
          ...(isOwner ? { reviewStatus: p.reviewStatus, visibility: p.visibility } : {}),
        })),
        ...videos.filter((v: any) => visibleVideoIds.has(v.id)).map((v: any) => ({
          id: v.id,
          title: v.title,
          cover: v.cover,
          createdAt: v.createdAt,
          kind: 'video',
          locked,
        }))
      ]
    }
  })

  // ── 我的专栏列表（用于选择器） ──────────────────────────────────────────────
  // 仅展示作者自己「可投递内容」的专栏：已通过审核 + 状态 active
  app.get('/columns/mine', { preHandler: app.authenticate }, async (req) => {
    const items = await app.prisma.column.findMany({
      where: { authorId: req.user!.sub, status: 'active', reviewStatus: 'approved' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, title: true, postsCount: true, subscribersCount: true, reviewStatus: true },
    })
    return { items }
  })
}
