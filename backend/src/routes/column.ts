import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publishGlobalRealtimeEvent } from './ws.js'

const CreateColumn = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  cover: z.string().url().optional().nullable(),
  pricing: z.enum(['free', 'paid', 'mixed']).default('free'),
  price: z.number().min(0).max(99999).default(0),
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
      frequency: col.frequency,
      subscribersCount: col.subscribersCount,
      postsCount: col.postsCount,
      status: col.status,
      createdAt: col.createdAt,
      updatedAt: col.updatedAt,
      author: col.author ? { id: col.author.id, name: col.author.nickname, avatar: col.author.avatar } : undefined,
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
    const col = await app.prisma.column.create({
      data: {
        authorId: req.user!.sub,
        title: body.title,
        description: body.description || null,
        cover: body.cover || null,
        pricing: body.pricing,
        price: body.price,
        frequency: body.frequency || null,
        reviewStatus: 'pending',  // 先审后发：新专栏默认待审核
      },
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
    const updated = await app.prisma.column.update({
      where: { id },
      data: {
        title: body.title,
        description: body.description,
        cover: body.cover,
        pricing: body.pricing,
        price: body.price,
        frequency: body.frequency,
        reviewStatus: 'pending',  // 修改后重新进入审核
        reviewNote: null,
      },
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
  app.post('/columns/:id/subscribe', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findUnique({ where: { id } })
    if (!col) throw app.httpErrors.notFound()

    const existing = await app.prisma.columnSubscription.findUnique({
      where: { columnId_userId: { columnId: id, userId: req.user!.sub } },
    })

    if (existing) {
      await app.prisma.$transaction([
        app.prisma.columnSubscription.delete({ where: { id: existing.id } }),
        app.prisma.column.update({ where: { id }, data: { subscribersCount: { decrement: 1 } } }),
      ])
      return { subscribed: false }
    }

    await app.prisma.$transaction([
      app.prisma.columnSubscription.create({ data: { columnId: id, userId: req.user!.sub } }),
      app.prisma.column.update({ where: { id }, data: { subscribersCount: { increment: 1 } } }),
    ])
    return { subscribed: true }
  })

  // ── 专栏内容列表（帖子 + 视频） ────────────────────────────────────────
  app.get('/columns/:id/contents', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const col = await app.prisma.column.findUnique({ where: { id } })
    if (!col) throw app.httpErrors.notFound()

    const isOwner = req.user?.sub === col.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'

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
      items: [
        ...posts.map((p: any) => ({ id: p.id, title: p.title, cover: p.cover, createdAt: p.createdAt, kind: 'post', ...(isOwner ? { reviewStatus: p.reviewStatus, visibility: p.visibility } : {}) })),
        ...videos.filter((v: any) => visibleVideoIds.has(v.id)).map((v: any) => ({ id: v.id, title: v.title, cover: v.cover, createdAt: v.createdAt, kind: 'video' }))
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
