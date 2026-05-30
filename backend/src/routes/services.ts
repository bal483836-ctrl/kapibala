/**
 * 服务市场路由模块
 * 模块职责：服务发布、下单、状态流转与管理员审核
 * 主要端点分类：
 *   - 服务 CRUD：/services、/services/:id
 *   - 订单流程：/services/:id/order、/services/orders/*（accept/start/deliver/complete/cancel）
 *   - 管理端：/admin/services、/admin/services/:id/approve|reject
 *   - 元数据：/services/categories
 * 涉及表/服务：Service、ServiceOrder、Notification、AuditLog；service-settlement
 */
import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import {
  createServiceOrderHoldLedger,
  refundHeldServiceOrder,
  settleCompletedServiceOrder
} from '../services/service-settlement.js'
import { publishGlobalRealtimeEvent } from './ws.js'
import { requireAdmin } from '../lib/admin-guard.js'

/** Audit + notify helper for order state transitions. */
// 中文摘要：写入订单状态流转的审计日志并通知相关方
async function logOrderTransition(
  app: FastifyInstance,
  args: {
    orderId: string
    actorId: string
    prevStatus: string
    nextStatus: string
    action: string
    payload?: Record<string, unknown>
  }
) {
  await app.prisma.auditLog.create({
    data: {
      actorId: args.actorId,
      entityType: 'service-order',
      entityId: args.orderId,
      action: args.action,
      visibility: 'admin',
      payload: {
        previousStatus: args.prevStatus,
        nextStatus: args.nextStatus,
        ...(args.payload ?? {})
      }
    }
  }).catch(() => undefined)
}

// 中文摘要：向订单当事人写入站内通知
function notifyOrderParty(
  app: FastifyInstance,
  args: {
    userId: string
    title: string
    body: string
    orderId: string
    type?: 'ORDER' | 'SALE' | 'SYSTEM' | 'REVIEW'
  }
) {
  return app.prisma.notification.create({
    data: {
      userId: args.userId,
      type: args.type || 'ORDER',
      title: args.title,
      body: args.body,
      refUrl: `/orders/${args.orderId}`,
      metadata: { orderId: args.orderId }
    }
  }).catch(() => undefined)
}

const ServiceBody = z.object({
  title: z.string().min(1).max(100),
  description: z.string().min(10).max(5000),
  category: z.string().default('other'),
  price: z.number().positive().max(99999),
  cover: z.string().url().optional(),
  tags: z.array(z.string()).default([]),
  responseTime: z.string().optional(),
})

// 中文摘要：解析查询字符串中的分页参数
function paginated(raw: Record<string, unknown>) {
  return z.object({
    page: z.coerce.number().default(1),
    pageSize: z.coerce.number().max(50).default(12),
    kw: z.string().optional(),
    category: z.string().optional(),
    sort: z.enum(['newest', 'popular', 'rating']).default('newest'),
  }).parse(raw)
}

const serviceDetailPresets: Record<string, {
  guarantees: string[]
  deliverables: string[]
  serviceMode: string
  serviceCycle: string
  experience: string
  followerCount: number
}> = {
  'AI 模型生产部署全流程咨询': {
    guarantees: ['不满意全额退款', '30天跟踪答疑', '平台担保交易', '专业资质认证'],
    deliverables: ['部署方案诊断与资源评估', '推理框架与量化策略建议', '上线监控与告警清单', '风险项与优化优先级路线图'],
    serviceMode: '一次性深度咨询',
    serviceCycle: '咨询 + 30天跟踪答疑',
    experience: '5年 MLOps 经验',
    followerCount: 12400,
  },
  '企业级 RAG 系统架构设计': {
    guarantees: ['需求澄清会议', '架构文档交付', '7天答疑支持', '平台担保交易'],
    deliverables: ['知识库切分与召回方案', 'Embedding/重排序模型选型', '评测指标与验收建议', 'POC 到生产演进路线'],
    serviceMode: '架构设计顾问',
    serviceCycle: '1次方案评审 + 7天在线答疑',
    experience: '8年检索与架构经验',
    followerCount: 8900,
  },
  'AIGC 视觉资产定制与 LoRA 训练': {
    guarantees: ['支持风格样张确认', '可追加1轮小改', '平台担保交易', '交付文件可复用'],
    deliverables: ['LoRA 训练建议与素材规范', '出图工作流配置方案', '品牌视觉一致性建议', '交付提示词与参数模板'],
    serviceMode: '定制方案咨询',
    serviceCycle: '需求沟通 + 14天交付支持',
    experience: '4年生成式视觉经验',
    followerCount: 7300,
  },
  'AI 应用代码审查与性能优化': {
    guarantees: ['问题清单可复现', '关键瓶颈逐项说明', '优化建议可落地', '7天追踪答疑'],
    deliverables: ['前后端性能诊断报告', '关键链路优化建议', '工程化与监控改进项', '必要时提供 patch 方向'],
    serviceMode: '代码审查顾问',
    serviceCycle: '1次深度审查 + 7天追踪答疑',
    experience: '6年前后端工程经验',
    followerCount: 9600,
  },
}

const categoryDetailFallback: Record<string, Omit<(typeof serviceDetailPresets)[string], 'followerCount'>> = {
  deploy: {
    guarantees: ['平台担保交易', '方案可落地', '支持复盘答疑', '不满意可协商退款'],
    deliverables: ['现状评估', '部署建议', '监控清单', '风险说明'],
    serviceMode: '部署咨询',
    serviceCycle: '咨询 + 7天答疑',
    experience: '资深部署顾问',
  },
  dev: {
    guarantees: ['需求梳理', '方案文档交付', '实施建议清晰', '平台担保交易'],
    deliverables: ['架构方案', '选型建议', '实施路线图', '验收建议'],
    serviceMode: '方案咨询',
    serviceCycle: '1次方案会议 + 7天答疑',
    experience: '资深 AI 应用开发经验',
  },
  review: {
    guarantees: ['问题定位清晰', '建议可执行', '支持复盘答疑', '平台担保交易'],
    deliverables: ['问题清单', '优化建议', '性能分析', '后续路线'],
    serviceMode: '代码审查',
    serviceCycle: '一次审查 + 7天答疑',
    experience: '资深工程优化经验',
  },
  other: {
    guarantees: ['平台担保交易', '服务过程透明', '交付内容明确', '支持售后沟通'],
    deliverables: ['需求分析', '方案建议', '交付说明', '后续答疑'],
    serviceMode: '定制咨询',
    serviceCycle: '需求沟通 + 7天答疑',
    experience: '资深服务顾问',
  },
}

// 中文摘要：根据服务类型挑选展示预设（默认套餐/响应时长等）
function getServicePreset(service: { title: string, category: string, author?: { level?: number | null } | null }) {
  const preset = serviceDetailPresets[service.title] || categoryDetailFallback[service.category] || categoryDetailFallback.other
  return {
    ...preset,
    followerCount: serviceDetailPresets[service.title]?.followerCount ?? Math.max(1200, (service.author?.level ?? 1) * 2600),
  }
}

// 中文摘要：把订单状态枚举翻译为中文标签
function getServiceOrderStatusLabel(status: string) {
  switch (status) {
    case 'PENDING':
      return '待确认'
    case 'CONFIRMED':
      return '已确认'
    case 'IN_PROGRESS':
      return '待收货'
    case 'COMPLETED':
      return '已完成'
    case 'CANCELLED':
      return '已取消'
    case 'REFUNDED':
      return '已退款'
    default:
      return status
  }
}

// 中文摘要：把订单实体序列化为前端 DTO（含买/卖家视角）
function serializeServiceOrder(
  order: {
    id: string
    status: string
    amount: Prisma.Decimal | number
    requirement: string | null
    deliverable: string | null
    createdAt: Date
    updatedAt: Date
    completedAt?: Date | null
    buyerId: string
    sellerId: string
    service: { id: string; title: string; cover: string | null; category: string; price: Prisma.Decimal | number; status: string }
    buyer: { id: string; nickname: string | null; username: string | null; avatar: string | null }
    seller: { id: string; nickname: string | null; username: string | null; avatar: string | null }
  },
  currentUserId: string
) {
  const isBuyer = order.buyerId === currentUserId
  const counterpart = isBuyer ? order.seller : order.buyer
  return {
    id: order.id,
    status: order.status.toLowerCase(),
    statusLabel: getServiceOrderStatusLabel(order.status),
    amount: Number(order.amount),
    requirement: order.requirement,
    deliverable: order.deliverable,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    completedAt: order.completedAt ?? null,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    service: {
      id: order.service.id,
      title: order.service.title,
      cover: order.service.cover,
      category: order.service.category,
      price: Number(order.service.price),
      status: order.service.status.toLowerCase(),
    },
    buyer: {
      id: order.buyer.id,
      name: order.buyer.nickname || order.buyer.username || '买家',
      avatar: order.buyer.avatar,
    },
    seller: {
      id: order.seller.id,
      name: order.seller.nickname || order.seller.username || '服务商',
      avatar: order.seller.avatar,
    },
    counterpart: {
      id: counterpart.id,
      name: counterpart.nickname || counterpart.username || (isBuyer ? '服务商' : '买家'),
      avatar: counterpart.avatar,
    },
    canDeliver: !isBuyer && ['PENDING', 'CONFIRMED', 'IN_PROGRESS'].includes(order.status),
    canConfirm: isBuyer && ['CONFIRMED', 'IN_PROGRESS'].includes(order.status),
  }
}

export function registerServiceRoutes(app: FastifyInstance) {

  // ── 服务列表 ──────────────────────────────────────────────────────────────
  app.get('/services', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    // 先审后发：只展示审核通过且状态为 ACTIVE 的服务
    const where: Prisma.ServiceWhereInput = { status: 'ACTIVE', reviewStatus: 'approved' }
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
    const isPreview = (req.query as Record<string, string>).preview === '1'
    const service = await app.prisma.service.findFirst({
      // 先审后发：非预览模式下只展示审核通过且状态为 ACTIVE 的服务（作者预览自己服务时不受限制）
      where: isPreview ? { id } : { id, status: 'ACTIVE', reviewStatus: 'approved' },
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

    const [completedOrdersCount, completedReviewsCount] = await Promise.all([
      app.prisma.serviceOrder.count({ where: { serviceId: service.id, status: 'COMPLETED' } }),
      app.prisma.serviceOrder.count({ where: { serviceId: service.id, status: 'COMPLETED', rating: { not: null } } }),
    ])
    const preset = getServicePreset(service)

    return {
      ...service,
      price: Number(service.price),
      rating: Number(service.rating),
      ordersCount: completedOrdersCount,
      reviewsCount: completedReviewsCount,
      guarantees: preset.guarantees,
      deliverables: preset.deliverables,
      serviceMode: preset.serviceMode,
      serviceCycle: preset.serviceCycle,
      experience: preset.experience,
      followerCount: preset.followerCount,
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
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'service', contentId: service.id, title: body.title, authorId: req.user!.sub, ts: Date.now() })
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

    // 只能购买审核通过且状态为 ACTIVE 的服务
    const service = await app.prisma.service.findFirst({ where: { id, status: 'ACTIVE', reviewStatus: 'approved' } })
    if (!service) throw app.httpErrors.notFound()
    if (service.authorId === req.user!.sub) throw app.httpErrors.badRequest('不能购买自己的服务')

    // 创建订单并冻结金额（余额校验放进事务内，避免 TOCTOU 双花）
    let order: { id: string } & Record<string, unknown>
    try {
      order = await app.prisma.$transaction(async (prismaTx) => {
        // 事务内取最新钱包；若不存在则 upsert 一个 0 余额钱包再校验
        const wallet = await prismaTx.wallet.upsert({
          where: { userId: req.user!.sub },
          create: { userId: req.user!.sub },
          update: {},
        })
        const available = Number(wallet.cashCny) - Number(wallet.frozenCny)
        if (available < Number(service.price)) {
          throw Object.assign(new Error('余额不足，请先充值'), { code: 'INSUFFICIENT_BALANCE' })
        }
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
        await createServiceOrderHoldLedger(prismaTx, {
          orderId: newOrder.id,
          serviceId: service.id,
          buyerId: req.user!.sub,
          sellerId: service.authorId,
          amount: service.price,
        })
        return newOrder
      })
    } catch (e: any) {
      if (e?.code === 'INSUFFICIENT_BALANCE') throw app.httpErrors.badRequest(e.message)
      throw e
    }

    const [buyer, seller] = await Promise.all([
      app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { id: true, nickname: true, username: true, avatar: true } }),
      app.prisma.user.findUnique({ where: { id: service.authorId }, select: { id: true, nickname: true, username: true, avatar: true } })
    ])
    const buyerName = buyer?.nickname || buyer?.username || '买家'
    const sellerName = seller?.nickname || seller?.username || '服务商'

    await Promise.all([
      app.prisma.notification.create({
        data: {
          userId: service.authorId,
          type: 'ORDER',
          title: `订单 #${order.id.slice(-8)} 待处理`,
          body: body.requirement || '买家已创建订单，等待你确认需求并开始交付。',
          avatar: buyer?.avatar || undefined,
          refUrl: `/orders/${order.id}`,
          metadata: {
            actorId: buyer?.id,
            actorName: buyerName,
            actorAvatar: buyer?.avatar,
            actorSubtitle: '待确认',
            sourceTitle: service.title,
            listTitle: `订单 #${order.id.slice(-8)} 待处理`,
            listSummary: body.requirement || '买家已创建订单，等待你确认需求并开始交付。',
            detailTitle: '订单进度更新',
            detailBody: body.requirement || '买家已创建订单，当前订单等待服务商确认并开始交付。'
          }
        }
      }),
      app.prisma.notification.create({
        data: {
          userId: req.user!.sub,
          type: 'ORDER',
          title: `订单 #${order.id.slice(-8)} 已创建`,
          body: '订单已创建，等待服务商处理。',
          avatar: seller?.avatar || undefined,
          refUrl: `/orders/${order.id}`,
          read: true,
          metadata: {
            actorId: seller?.id,
            actorName: sellerName,
            actorAvatar: seller?.avatar,
            actorSubtitle: '待确认',
            sourceTitle: service.title,
            listTitle: `订单 #${order.id.slice(-8)} 已创建`,
            listSummary: '订单已创建，等待服务商处理。',
            detailTitle: '订单进度更新',
            detailBody: '订单已创建，平台已冻结对应金额，等待服务商开始处理。'
          }
        }
      })
    ])

    return { orderId: order.id, status: order.status }
  })

  // ── 我的订单列表 ──────────────────────────────────────────────────────────
  app.get('/services/orders', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const query = z.object({
      role: z.enum(['buyer', 'seller', 'all']).default('all'),
      status: z.string().trim().optional(),
      take: z.coerce.number().int().min(1).max(50).default(20)
    }).parse(req.query)

    const where: Prisma.ServiceOrderWhereInput = {
      ...(query.role === 'buyer'
        ? { buyerId: userId }
        : query.role === 'seller'
          ? { sellerId: userId }
          : { OR: [{ buyerId: userId }, { sellerId: userId }] })
    }

    const normalizedStatus = query.status?.toUpperCase()
    if (normalizedStatus) where.status = normalizedStatus as any

    const orders = await app.prisma.serviceOrder.findMany({
      where,
      take: query.take,
      orderBy: { updatedAt: 'desc' },
      include: {
        service: { select: { id: true, title: true, cover: true, category: true, price: true, status: true } },
        buyer: { select: { id: true, nickname: true, username: true, avatar: true } },
        seller: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })

    return {
      items: orders.map((order) => serializeServiceOrder(order, userId))
    }
  })

  // ── 订单详情 ──────────────────────────────────────────────────────────────
  app.get('/services/orders/:orderId', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { orderId } = req.params as { orderId: string }

    const order = await app.prisma.serviceOrder.findFirst({
      where: {
        id: orderId,
        OR: [{ buyerId: userId }, { sellerId: userId }]
      },
      include: {
        service: { select: { id: true, title: true, cover: true, category: true, price: true, status: true } },
        buyer: { select: { id: true, nickname: true, username: true, avatar: true } },
        seller: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })

    if (!order) throw app.httpErrors.notFound('订单不存在')

    return {
      order: serializeServiceOrder(order, userId)
    }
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
      await settleCompletedServiceOrder(prismaTx, {
        orderId,
        serviceId: order.serviceId,
        serviceTitle: order.service.title,
        buyerId: req.user!.sub,
        sellerId: order.sellerId,
        amount: order.amount,
        rating: body.rating,
        review: body.review,
      })
    })

    const [buyer, seller] = await Promise.all([
      app.prisma.user.findUnique({ where: { id: order.buyerId }, select: { id: true, nickname: true, username: true, avatar: true } }),
      app.prisma.user.findUnique({ where: { id: order.sellerId }, select: { id: true, nickname: true, username: true, avatar: true } })
    ])
    const buyerName = buyer?.nickname || buyer?.username || '买家'
    const sellerName = seller?.nickname || seller?.username || '服务商'

    await Promise.all([
      app.prisma.notification.create({
        data: {
          userId: order.sellerId,
          type: 'SALE',
          title: `订单 #${orderId.slice(-8)} 已确认收货`,
          body: '买家已确认收货，款项已结算到你的钱包。',
          avatar: buyer?.avatar || undefined,
          refUrl: `/orders/${orderId}`,
          metadata: {
            actorId: buyer?.id,
            actorName: buyerName,
            actorAvatar: buyer?.avatar,
            actorSubtitle: '订单已完成',
            sourceTitle: order.service.title,
            listTitle: `订单 #${orderId.slice(-8)} 已确认收货`,
            listSummary: '买家已确认收货，款项已结算到你的钱包。',
            detailTitle: '订单已完成',
            detailBody: '买家已确认收货，平台已按规则将本次交易收入结算到你的钱包。'
          }
        }
      }),
      app.prisma.notification.create({
        data: {
          userId: order.buyerId,
          type: 'REVIEW',
          title: `订单 #${orderId.slice(-8)} 已完成`,
          body: '你已确认收货，订单交易已完成。',
          avatar: seller?.avatar || undefined,
          refUrl: `/orders/${orderId}`,
          read: true,
          metadata: {
            actorId: seller?.id,
            actorName: sellerName,
            actorAvatar: seller?.avatar,
            actorSubtitle: '订单已完成',
            sourceTitle: order.service.title,
            listTitle: `订单 #${orderId.slice(-8)} 已完成`,
            listSummary: '你已确认收货，订单交易已完成。',
            detailTitle: '订单已完成',
            detailBody: '你已确认收货，订单交易已完成；如需继续沟通，可通过私信联系服务商。'
          }
        }
      })
    ])

    return { ok: true }
  })

  // ── 卖家接单：PENDING → CONFIRMED ──────────────────────────────────────────
  app.post('/services/orders/:orderId/accept', { preHandler: app.authenticate }, async (req) => {
    const { orderId } = req.params as { orderId: string }
    const sellerId = req.user!.sub
    const order = await app.prisma.serviceOrder.findFirst({
      where: { id: orderId, sellerId, status: 'PENDING' }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或状态不允许操作')

    const updated = await app.prisma.serviceOrder.update({
      where: { id: orderId },
      data: { status: 'CONFIRMED' }
    })

    await Promise.all([
      logOrderTransition(app, {
        orderId, actorId: sellerId, prevStatus: 'PENDING', nextStatus: 'CONFIRMED', action: 'order.accepted'
      }),
      notifyOrderParty(app, {
        userId: order.buyerId,
        orderId,
        title: `订单 #${orderId.slice(-8)} 已确认`,
        body: '服务商已确认你的订单，将开始处理。'
      })
    ])
    return { ok: true, status: updated.status }
  })

  // ── 卖家开始交付：CONFIRMED → IN_PROGRESS ─────────────────────────────────
  app.post('/services/orders/:orderId/start', { preHandler: app.authenticate }, async (req) => {
    const { orderId } = req.params as { orderId: string }
    const sellerId = req.user!.sub
    const order = await app.prisma.serviceOrder.findFirst({
      where: { id: orderId, sellerId, status: 'CONFIRMED' }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或状态不允许操作')

    const updated = await app.prisma.serviceOrder.update({
      where: { id: orderId },
      data: { status: 'IN_PROGRESS' }
    })

    await Promise.all([
      logOrderTransition(app, {
        orderId, actorId: sellerId, prevStatus: 'CONFIRMED', nextStatus: 'IN_PROGRESS', action: 'order.started'
      }),
      notifyOrderParty(app, {
        userId: order.buyerId,
        orderId,
        title: `订单 #${orderId.slice(-8)} 进行中`,
        body: '服务商已开始处理你的订单。'
      })
    ])
    return { ok: true, status: updated.status }
  })

  // ── 卖家提交交付物（保持 IN_PROGRESS，仅更新 deliverable）────────────────
  app.post('/services/orders/:orderId/deliver', { preHandler: app.authenticate }, async (req) => {
    const { orderId } = req.params as { orderId: string }
    const body = z.object({
      deliverable: z.string().min(1).max(5000)
    }).parse(req.body)
    const sellerId = req.user!.sub

    const order = await app.prisma.serviceOrder.findFirst({
      where: {
        id: orderId,
        sellerId,
        status: { in: ['CONFIRMED', 'IN_PROGRESS'] as any }
      }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或状态不允许操作')

    const prevStatus = String(order.status)
    const updated = await app.prisma.serviceOrder.update({
      where: { id: orderId },
      data: { status: 'IN_PROGRESS', deliverable: body.deliverable }
    })

    await Promise.all([
      logOrderTransition(app, {
        orderId, actorId: sellerId, prevStatus, nextStatus: 'IN_PROGRESS',
        action: 'order.delivered', payload: { deliverableLength: body.deliverable.length }
      }),
      notifyOrderParty(app, {
        userId: order.buyerId,
        orderId,
        title: `订单 #${orderId.slice(-8)} 已交付`,
        body: '服务商已提交交付物，请前往订单详情验收。'
      })
    ])
    return { ok: true, status: updated.status }
  })

  // ── 取消订单：PENDING/CONFIRMED 任一方可取消，自动退款 ───────────────────
  app.post('/services/orders/:orderId/cancel', { preHandler: app.authenticate }, async (req) => {
    const { orderId } = req.params as { orderId: string }
    const body = z.object({
      reason: z.string().min(1).max(500).default('用户主动取消')
    }).parse(req.body)
    const userId = req.user!.sub

    const order = await app.prisma.serviceOrder.findFirst({
      where: {
        id: orderId,
        OR: [{ buyerId: userId }, { sellerId: userId }],
        status: { in: ['PENDING', 'CONFIRMED'] as any }
      },
      include: { service: { select: { id: true, title: true } } }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或当前状态不允许取消')

    const prevStatus = String(order.status)
    const cancellingParty = order.buyerId === userId ? 'buyer' : 'seller'

    await app.prisma.$transaction(async (tx) => {
      await refundHeldServiceOrder(tx, {
        orderId,
        serviceId: order.serviceId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        amount: order.amount,
        reason: body.reason,
        finalStatus: 'CANCELLED'
      })
    })

    await Promise.all([
      logOrderTransition(app, {
        orderId, actorId: userId, prevStatus, nextStatus: 'CANCELLED',
        action: `order.cancelled.by_${cancellingParty}`,
        payload: { reason: body.reason }
      }),
      notifyOrderParty(app, {
        userId: order.buyerId,
        orderId,
        type: 'SYSTEM',
        title: `订单 #${orderId.slice(-8)} 已取消`,
        body: `订单已取消：${body.reason}。冻结金额已退回。`
      }),
      notifyOrderParty(app, {
        userId: order.sellerId,
        orderId,
        type: 'SYSTEM',
        title: `订单 #${orderId.slice(-8)} 已取消`,
        body: `${cancellingParty === 'buyer' ? '买家' : '你'}取消了该订单：${body.reason}`
      })
    ])

    return { ok: true, status: 'CANCELLED', cancellingParty }
  })

  // ===== Admin: service review =====

  // 中文摘要：管理员审核服务列表，可按状态过滤
  app.get('/admin/services', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const q = z.object({
      page: z.coerce.number().min(1).default(1),
      pageSize: z.coerce.number().min(1).max(50).default(20),
      reviewStatus: z.enum(['pending', 'approved', 'rejected', 'suggested']).optional(),
      status: z.enum(['DRAFT', 'PENDING', 'ACTIVE', 'PAUSED', 'REJECTED']).optional()
    }).parse(req.query)

    const where: any = {}
    if (q.reviewStatus) where.reviewStatus = q.reviewStatus
    if (q.status) where.status = q.status

    const [total, items] = await Promise.all([
      app.prisma.service.count({ where }),
      app.prisma.service.findMany({
        where,
        orderBy: [{ reviewStatus: 'asc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: { select: { id: true, nickname: true, username: true, avatar: true } } }
      })
    ])

    return { total, page: q.page, pageSize: q.pageSize, items }
  })

  // 中文摘要：管理员审核通过某个服务
  app.post('/admin/services/:id/approve', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const { id } = req.params as { id: string }
    const body = z.object({ note: z.string().max(500).optional() }).parse(req.body ?? {})

    const service = await app.prisma.service.findUnique({ where: { id } })
    if (!service) throw app.httpErrors.notFound('服务不存在')

    const updated = await app.prisma.service.update({
      where: { id },
      data: { reviewStatus: 'approved', reviewNote: body.note ?? null, status: 'ACTIVE' }
    })

    await app.prisma.auditLog.create({
      data: {
        actorId: req.user!.sub,
        entityType: 'service',
        entityId: id,
        action: 'service.approved',
        visibility: 'admin',
        payload: { previousStatus: service.status, note: body.note ?? null }
      }
    }).catch(() => undefined)

    await app.prisma.notification.create({
      data: {
        userId: service.authorId,
        type: 'SYSTEM',
        title: '服务已通过审核',
        body: body.note || `《${service.title}》已通过审核并上架。`,
        refUrl: `/services/${id}`,
        metadata: { serviceId: id }
      }
    }).catch(() => undefined)

    return { ok: true, status: updated.status, reviewStatus: updated.reviewStatus }
  })

  // 中文摘要：管理员驳回某个服务并填写原因
  app.post('/admin/services/:id/reject', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const { id } = req.params as { id: string }
    const body = z.object({ note: z.string().min(1).max(500) }).parse(req.body)

    const service = await app.prisma.service.findUnique({ where: { id } })
    if (!service) throw app.httpErrors.notFound('服务不存在')

    const updated = await app.prisma.service.update({
      where: { id },
      data: { reviewStatus: 'rejected', reviewNote: body.note, status: 'REJECTED' }
    })

    await app.prisma.auditLog.create({
      data: {
        actorId: req.user!.sub,
        entityType: 'service',
        entityId: id,
        action: 'service.rejected',
        visibility: 'admin',
        payload: { previousStatus: service.status, note: body.note }
      }
    }).catch(() => undefined)

    await app.prisma.notification.create({
      data: {
        userId: service.authorId,
        type: 'SYSTEM',
        title: '服务未通过审核',
        body: body.note,
        refUrl: `/services/${id}`,
        metadata: { serviceId: id }
      }
    }).catch(() => undefined)

    return { ok: true, status: updated.status, reviewStatus: updated.reviewStatus }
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
