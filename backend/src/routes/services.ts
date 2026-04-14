import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'

const ServiceBody = z.object({
  title: z.string().min(1).max(100),
  description: z.string().min(10).max(5000),
  category: z.string().default('other'),
  price: z.number().positive().max(99999),
  cover: z.string().url().optional(),
  tags: z.array(z.string()).default([]),
  responseTime: z.string().optional(),
})

function paginated(raw: Record<string, unknown>) {
  return z.object({
    page: z.coerce.number().default(1),
    pageSize: z.coerce.number().max(50).default(12),
    kw: z.string().optional(),
    category: z.string().optional(),
    sort: z.enum(['newest', 'popular', 'rating']).default('newest'),
  }).parse(raw)
}

export function registerServiceRoutes(app: FastifyInstance) {

  // ── 服务列表 ──────────────────────────────────────────────────────────────
  app.get('/services', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: Prisma.ServiceWhereInput = { status: 'ACTIVE' }
    if (q.kw) {
      where.OR = [
        { title: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } },
      ]
    }
    if (q.category && q.category !== 'all') where.category = q.category

    const orderBy: Prisma.ServiceOrderByWithRelationInput =
      q.sort === 'popular' ? { ordersCount: 'desc' }
      : q.sort === 'rating' ? { rating: 'desc' }
      : { createdAt: 'desc' }

    const [total, items] = await Promise.all([
      app.prisma.service.count({ where }),
      app.prisma.service.findMany({
        where,
        include: { author: { select: { id: true, nickname: true, avatar: true, level: true } } },
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description.slice(0, 120) + (s.description.length > 120 ? '…' : ''),
        category: s.category,
        price: Number(s.price),
        cover: s.cover,
        tags: s.tags,
        rating: Number(s.rating),
        reviewsCount: s.reviewsCount,
        ordersCount: s.ordersCount,
        responseTime: s.responseTime,
        author: s.author,
        createdAt: s.createdAt,
      }))
    }
  })

  // ── 服务详情 ──────────────────────────────────────────────────────────────
  app.get('/services/:id', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const service = await app.prisma.service.findFirst({
      where: { id, status: 'ACTIVE' },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, bio: true, level: true } },
        orders: {
          where: { status: 'COMPLETED', rating: { not: null } },
          select: { rating: true, review: true, createdAt: true, buyer: { select: { nickname: true, avatar: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }
      }
    })
    if (!service) throw app.httpErrors.notFound()
    return {
      ...service,
      price: Number(service.price),
      rating: Number(service.rating),
    }
  })

  // ── 发布服务 ──────────────────────────────────────────────────────────────
  app.post('/services', { preHandler: app.authenticate }, async (req) => {
    const body = ServiceBody.parse(req.body)
    const service = await app.prisma.service.create({
      data: {
        authorId: req.user!.sub,
        ...body,
        status: 'PENDING', // 需要审核
      }
    })
    return { id: service.id, status: service.status }
  })

  // ── 更新服务 ──────────────────────────────────────────────────────────────
  app.patch('/services/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = ServiceBody.partial().parse(req.body)
    const service = await app.prisma.service.findFirst({ where: { id, authorId: req.user!.sub } })
    if (!service) throw app.httpErrors.notFound()
    const updated = await app.prisma.service.update({
      where: { id },
      data: { ...body, status: 'PENDING' } // 修改后重新审核
    })
    return { id: updated.id, status: updated.status }
  })

  // ── 删除服务 ──────────────────────────────────────────────────────────────
  app.delete('/services/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const service = await app.prisma.service.findFirst({ where: { id, authorId: req.user!.sub } })
    if (!service) throw app.httpErrors.notFound()
    await app.prisma.service.update({ where: { id }, data: { status: 'PAUSED' } })
    return { ok: true }
  })

  // ── 购买服务（创建订单）──────────────────────────────────────────────────
  app.post('/services/:id/order', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      requirement: z.string().optional(),
    }).parse(req.body)

    const service = await app.prisma.service.findFirst({ where: { id, status: 'ACTIVE' } })
    if (!service) throw app.httpErrors.notFound()
    if (service.authorId === req.user!.sub) throw app.httpErrors.badRequest('不能购买自己的服务')

    // 检查余额
    const wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    const available = wallet ? Number(wallet.cashCny) - Number(wallet.frozenCny) : 0
    if (available < Number(service.price)) throw app.httpErrors.badRequest('余额不足，请先充值')

    // 创建订单并冻结金额
    const order = await app.prisma.$transaction(async (prismaTx) => {
      await prismaTx.wallet.update({
        where: { userId: req.user!.sub },
        data: { frozenCny: { increment: service.price } }
      })
      const newOrder = await prismaTx.serviceOrder.create({
        data: {
          serviceId: id,
          buyerId: req.user!.sub,
          sellerId: service.authorId,
          amount: service.price,
          requirement: body.requirement,
        }
      })
      await prismaTx.transaction.create({
        data: {
          userId: req.user!.sub,
          kind: 'BUY',
          amount: -Number(service.price),
          status: 'PENDING',
          description: `购买服务：${service.title}`,
          reference: newOrder.id,
        }
      })
      return newOrder
    })

    return { orderId: order.id, status: order.status }
  })

  // ── 确认完成订单（买家确认）──────────────────────────────────────────────
  app.post('/services/orders/:orderId/complete', { preHandler: app.authenticate }, async (req) => {
    const { orderId } = req.params as { orderId: string }
    const body = z.object({
      rating: z.number().int().min(1).max(5),
      review: z.string().max(500).optional(),
    }).parse(req.body)

    const order = await app.prisma.serviceOrder.findFirst({
      where: { id: orderId, buyerId: req.user!.sub, status: 'IN_PROGRESS' },
      include: { service: true }
    })
    if (!order) throw app.httpErrors.notFound()

    await app.prisma.$transaction(async (prismaTx) => {
      // 完成订单
      await prismaTx.serviceOrder.update({
        where: { id: orderId },
        data: { status: 'COMPLETED', rating: body.rating, review: body.review }
      })
      // 解冻买家金额
      await prismaTx.wallet.update({
        where: { userId: req.user!.sub },
        data: { frozenCny: { decrement: order.amount }, cashCny: { decrement: order.amount } }
      })
      // 打款给卖家（扣除 10% 平台费）
      const platformFee = Number(order.amount) * 0.1
      const sellerAmount = Number(order.amount) - platformFee
      await prismaTx.wallet.upsert({
        where: { userId: order.sellerId },
        create: { userId: order.sellerId, cashCny: sellerAmount },
        update: { cashCny: { increment: sellerAmount } }
      })
      await prismaTx.transaction.create({
        data: {
          userId: order.sellerId,
          kind: 'SELL',
          amount: sellerAmount,
          status: 'SUCCESS',
          description: `服务收入：${order.service.title}（已扣除 10% 平台费）`,
          reference: orderId,
        }
      })
      // 更新服务评分
      const allRatings = await prismaTx.serviceOrder.findMany({
        where: { serviceId: order.serviceId, status: 'COMPLETED', rating: { not: null } },
        select: { rating: true }
      })
      const avgRating = allRatings.reduce((s, r) => s + (r.rating ?? 0), 0) / allRatings.length
      await prismaTx.service.update({
        where: { id: order.serviceId },
        data: {
          rating: Math.round(avgRating * 10) / 10,
          reviewsCount: allRatings.length,
          ordersCount: { increment: 1 }
        }
      })
    })

    return { ok: true }
  })

  // ── 服务分类列表 ──────────────────────────────────────────────────────────
  app.get('/services/categories', async () => {
    return [
      { id: 'all', label: '全部' },
      { id: 'deploy', label: '模型部署' },
      { id: 'dev', label: 'AI 开发' },
      { id: 'annotation', label: '数据标注' },
      { id: 'consulting', label: '培训咨询' },
      { id: 'review', label: '代码审查' },
      { id: 'other', label: '其他' },
    ]
  })
}
