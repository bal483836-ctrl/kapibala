import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { publicUser } from '../services/auth.js'

type AdminActor = { sub: string; role?: string }

type DailyPoint = {
  date: string
  label: string
  count: number
}

function ensureAdmin(user: { role?: string } | null | undefined) {
  return ['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())
}

function requireAdmin(app: FastifyInstance, user: AdminActor | undefined) {
  if (!ensureAdmin(user)) throw app.httpErrors.forbidden('仅管理员可访问')
}

function toDateLabel(date: Date) {
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${month}/${day}`
}

function startOfDay(date: Date) {
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  return target
}

function daysAgo(days: number) {
  const target = new Date()
  target.setDate(target.getDate() - days)
  return startOfDay(target)
}

function buildDailySeries(items: Array<Date | string>, days: number): DailyPoint[] {
  const start = daysAgo(days - 1)
  const counters = new Map<string, number>()
  for (let i = 0; i < days; i += 1) {
    const cursor = new Date(start)
    cursor.setDate(start.getDate() + i)
    counters.set(startOfDay(cursor).toISOString(), 0)
  }

  for (const raw of items) {
    const date = startOfDay(new Date(raw))
    if (date >= start) {
      const key = date.toISOString()
      counters.set(key, (counters.get(key) || 0) + 1)
    }
  }

  return [...counters.entries()].map(([iso, count]) => {
    const date = new Date(iso)
    return {
      date: iso,
      label: toDateLabel(date),
      count,
    }
  })
}

function sumSeries(items: Array<{ amount?: Prisma.Decimal | number | null; createdAt: Date | string }>, days: number) {
  const start = daysAgo(days - 1)
  const counters = new Map<string, number>()
  for (let i = 0; i < days; i += 1) {
    const cursor = new Date(start)
    cursor.setDate(start.getDate() + i)
    counters.set(startOfDay(cursor).toISOString(), 0)
  }

  for (const item of items) {
    const date = startOfDay(new Date(item.createdAt))
    if (date >= start) {
      const key = date.toISOString()
      const current = counters.get(key) || 0
      counters.set(key, current + Number(item.amount || 0))
    }
  }

  return [...counters.entries()].map(([iso, amount]) => ({
    date: iso,
    label: toDateLabel(new Date(iso)),
    amount: Math.round(amount * 100) / 100,
  }))
}

function serializeAdminUser(user: any) {
  return {
    ...publicUser(user),
    status: user.deletedAt ? 'suspended' : 'active',
    deletedAt: user.deletedAt,
    lastLoginAt: user.lastLoginAt,
    verification: user.verification
      ? {
          status: String(user.verification.status || '').toLowerCase(),
          reviewStatus: String(user.verification.reviewStatus || '').toLowerCase(),
          reviewedAt: user.verification.reviewedAt,
        }
      : null,
    wallet: user.wallet
      ? {
          cash: Number(user.wallet.cashCny || 0),
          frozen: Number(user.wallet.frozenCny || 0),
          available: Number(user.wallet.cashCny || 0) - Number(user.wallet.frozenCny || 0),
          points: user.wallet.points || 0,
        }
      : null,
    counts: {
      posts: user._count?.posts || 0,
      notes: user._count?.notes || 0,
      bankAccounts: user._count?.bankAccounts || 0,
      withdrawalRequests: user._count?.withdrawalRequests || 0,
    },
  }
}

function serializePost(post: any) {
  return {
    id: post.id,
    sourceType: 'post',
    title: post.title,
    excerpt: post.excerpt,
    type: String(post.type || '').toLowerCase(),
    category: post.category,
    visibility: String(post.visibility || '').toLowerCase(),
    featured: Boolean(post.featured),
    pinned: Boolean(post.pinned),
    status: post.deletedAt ? 'removed' : String(post.visibility || '').toUpperCase() === 'PRIVATE' ? 'hidden' : 'published',
    score: post.score,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    publishedAt: post.publishedAt,
    deletedAt: post.deletedAt,
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username,
          nickname: post.author.nickname,
          avatar: post.author.avatar,
        }
      : null,
    noteLinkCount: post.noteSources?.length || 0,
  }
}

function serializeNote(note: any) {
  return {
    id: note.id,
    sourceType: 'note',
    title: note.title,
    tags: note.tags || [],
    isPublic: Boolean(note.isPublic),
    pinned: Boolean(note.pinned),
    wordCount: note.wordCount || 0,
    status: note.isPublic ? 'published' : 'private',
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    owner: note.owner
      ? {
          id: note.owner.id,
          username: note.owner.username,
          nickname: note.owner.nickname,
          avatar: note.owner.avatar,
        }
      : null,
    publishLinks: (note.publishLinks || []).map((item: any) => ({
      id: item.id,
      postId: item.postId,
      status: item.status,
      createdAt: item.createdAt,
    })),
  }
}

function serializeVerification(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    realName: record.realName,
    idType: record.idType,
    idNumberMasked: record.idNumberMasked,
    status: String(record.status || '').toLowerCase(),
    reviewStatus: String(record.reviewStatus || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
  }
}

function serializeBankAccount(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    bankName: record.bankName,
    bankCode: record.bankCode,
    cardHolderName: record.cardHolderName,
    cardMasked: `**** **** **** ${record.cardLast4}`,
    cardLast4: record.cardLast4,
    phoneReserved: record.phoneReserved,
    status: String(record.status || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    isDefault: Boolean(record.isDefault),
    verified: Boolean(record.verified),
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
  }
}

function serializeWithdrawal(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    amount: Number(record.amount || 0),
    status: String(record.status || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    requestedAt: record.requestedAt,
    reviewedAt: record.reviewedAt,
    processedAt: record.processedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    failureReason: record.failureReason,
    transactionId: record.transactionId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
    bankAccount: record.bankAccount
      ? {
          id: record.bankAccount.id,
          bankName: record.bankAccount.bankName,
          cardMasked: `**** **** **** ${record.bankAccount.cardLast4}`,
          cardLast4: record.bankAccount.cardLast4,
        }
      : null,
  }
}

function serializeOrder(order: any) {
  return {
    id: order.id,
    amount: Number(order.amount || 0),
    status: String(order.status || '').toLowerCase(),
    requirement: order.requirement,
    deliverable: order.deliverable,
    rating: order.rating,
    review: order.review,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    service: order.service
      ? {
          id: order.service.id,
          title: order.service.title,
          category: order.service.category,
        }
      : null,
    buyer: order.buyer
      ? {
          id: order.buyer.id,
          username: order.buyer.username,
          nickname: order.buyer.nickname,
          avatar: order.buyer.avatar,
        }
      : null,
    seller: order.seller
      ? {
          id: order.seller.id,
          username: order.seller.username,
          nickname: order.seller.nickname,
          avatar: order.seller.avatar,
        }
      : null,
  }
}

async function createAuditLog(app: FastifyInstance, payload: {
  actorId?: string
  entityType: string
  entityId: string
  action: string
  visibility?: string
  payload?: Prisma.InputJsonValue
}) {
  await app.prisma.auditLog.create({
    data: {
      actorId: payload.actorId,
      entityType: payload.entityType,
      entityId: payload.entityId,
      action: payload.action,
      visibility: payload.visibility || 'admin',
      payload: payload.payload,
    }
  })
}

async function notifyUser(app: FastifyInstance, userId: string, title: string, body: string, refUrl?: string, metadata?: Prisma.InputJsonValue) {
  await app.prisma.notification.create({
    data: {
      userId,
      type: 'SYSTEM',
      title,
      body,
      refUrl,
      metadata,
    }
  })
}

async function applyWithdrawalDecision(
  app: FastifyInstance,
  request: any,
  actorId: string,
  decision: 'approve' | 'reject' | 'process' | 'success' | 'fail' | 'risk_block',
  reason?: string,
) {
  return app.prisma.$transaction(async (prismaTx) => {
    if (decision === 'approve') {
      return prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'APPROVED', reviewedAt: new Date(), reviewerId: actorId, rejectReason: null, riskReason: null }
      })
        .then(async (updated) => {
          await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'APPROVE', fromStatus: request.status, toStatus: 'APPROVED', reason } })
          return updated
        })
    }

    if (decision === 'process') {
      return prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'PROCESSING', reviewedAt: request.reviewedAt ?? new Date(), reviewerId: request.reviewerId ?? actorId, processedAt: new Date() }
      })
        .then(async (updated) => {
          await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'PROCESS', fromStatus: request.status, toStatus: 'PROCESSING', reason } })
          return updated
        })
    }

    if (decision === 'success') {
      const updated = await prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'SUCCESS', processedAt: new Date(), reviewerId: request.reviewerId ?? actorId }
      })
      if (request.transactionId) {
        await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: 'SUCCESS' } })
      }
      await prismaTx.wallet.update({
        where: { userId: request.userId },
        data: { frozenCny: { decrement: request.amount }, cashCny: { decrement: request.amount } }
      })
      await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'SUCCESS', fromStatus: request.status, toStatus: 'SUCCESS', reason } })
      await prismaTx.settlementLedger.create({
        data: {
          userId: request.userId,
          withdrawalId: request.id,
          transactionId: request.transactionId,
          kind: 'WITHDRAW_SUCCESS',
          amount: request.amount,
          direction: 'DEBIT',
          balanceDelta: -Number(request.amount),
          description: `提现成功 ¥${Number(request.amount).toFixed(2)}`,
          metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount?.cardLast4 }
        }
      })
      return updated
    }

    if (decision === 'risk_block') {
      const updated = await prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'RISK_BLOCKED', riskDecision: 'REVIEW', riskReason: reason ?? '提现触发风险拦截', reviewerId: actorId, reviewedAt: new Date() }
      })
      await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'RISK_BLOCK', fromStatus: request.status, toStatus: 'RISK_BLOCKED', reason } })
      return updated
    }

    await prismaTx.wallet.update({
      where: { userId: request.userId },
      data: { frozenCny: { decrement: request.amount } }
    })
    if (request.transactionId) {
      await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: decision === 'reject' ? 'CANCELLED' : 'FAILED' } })
    }
    const updated = await prismaTx.withdrawalRequest.update({
      where: { id: request.id },
      data: {
        status: decision === 'reject' ? 'REJECTED' : 'FAILED',
        reviewedAt: new Date(),
        reviewerId: actorId,
        rejectReason: decision === 'reject' ? reason ?? '提现审核拒绝' : null,
        failureReason: decision === 'fail' ? reason ?? '出款失败' : null,
      }
    })
    await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: decision === 'reject' ? 'REJECT' : 'FAIL', fromStatus: request.status, toStatus: decision === 'reject' ? 'REJECTED' : 'FAILED', reason } })
    await prismaTx.settlementLedger.create({
      data: {
        userId: request.userId,
        withdrawalId: request.id,
        transactionId: request.transactionId,
        kind: 'WITHDRAW_REVERT',
        amount: request.amount,
        direction: 'CREDIT',
        balanceDelta: Number(request.amount),
        description: decision === 'reject' ? '提现审核驳回，释放冻结金额' : '提现失败，释放冻结金额',
        metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount?.cardLast4 }
      }
    })
    return updated
  })
}

export function registerAdminRoutes(app: FastifyInstance) {
  app.get('/admin/overview', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const q = z.object({ days: z.coerce.number().int().min(7).max(30).default(7) }).parse(req.query || {})
    const start = daysAgo(q.days - 1)
    const since7d = daysAgo(6)

    const [
      recentUsers,
      recentPosts,
      recentNotes,
      recentOrders,
      recentRevenue,
      totalUsers,
      totalPosts,
      totalNotes,
      activeUsers7d,
      suspendedUsers,
      pendingWithdrawals,
      pendingVerifications,
      pendingBankAccounts,
      totalPlatformFee,
      totalVolume,
      redisState,
      activeSessions,
    ] = await Promise.all([
      app.prisma.user.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.post.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.note.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.serviceOrder.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.transaction.findMany({ where: { createdAt: { gte: start }, status: 'SUCCESS', kind: { in: ['BUY', 'SELL', 'REFUND', 'TOPUP'] } }, select: { createdAt: true, amount: true } }),
      app.prisma.user.count(),
      app.prisma.post.count({ where: { deletedAt: null } }),
      app.prisma.note.count(),
      app.prisma.user.count({ where: { lastLoginAt: { gte: since7d }, deletedAt: null } }),
      app.prisma.user.count({ where: { deletedAt: { not: null } } }),
      app.prisma.withdrawalRequest.count({ where: { status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING'] } } }),
      app.prisma.userVerification.count({ where: { status: { in: ['PENDING', 'RISK_REVIEW'] } } }),
      app.prisma.bankAccount.count({ where: { status: { in: ['PENDING', 'RISK_HOLD'] } } }),
      app.prisma.settlementLedger.aggregate({ _sum: { amount: true }, where: { kind: 'PLATFORM_FEE' } }),
      app.prisma.transaction.aggregate({ _sum: { amount: true }, where: { kind: { in: ['BUY', 'SELL'] }, status: 'SUCCESS' } }),
      app.redis.ping().catch(() => 'DOWN'),
      app.prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
    ])

    return {
      cards: {
        totalUsers,
        activeUsers7d,
        suspendedUsers,
        totalPosts,
        totalNotes,
        totalOrders: await app.prisma.serviceOrder.count(),
        pendingWithdrawals,
        pendingVerifications,
        pendingBankAccounts,
        platformFeeTotal: Number(totalPlatformFee._sum.amount || 0),
        transactionVolume: Math.abs(Number(totalVolume._sum.amount || 0)),
      },
      series: {
        users: buildDailySeries(recentUsers.map((item: { createdAt: Date }) => item.createdAt), q.days),
        content: buildDailySeries([...recentPosts, ...recentNotes].map((item) => item.createdAt), q.days),
        orders: buildDailySeries(recentOrders.map((item: { createdAt: Date }) => item.createdAt), q.days),
        revenue: sumSeries(recentRevenue, q.days),
      },
      system: {
        redis: redisState === 'PONG' ? 'up' : 'down',
        postgres: 'up',
        activeSessions,
        generatedAt: new Date().toISOString(),
      }
    }
  })

  app.get('/admin/users', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      role: z.enum(['all', 'user', 'creator', 'moderator', 'admin']).default('all'),
      status: z.enum(['all', 'active', 'suspended']).default('all'),
      verificationStatus: z.enum(['all', 'pending', 'verified', 'rejected', 'risk_review']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.UserWhereInput = {}
    if (q.query) {
      where.OR = [
        { username: { contains: q.query, mode: 'insensitive' } },
        { nickname: { contains: q.query, mode: 'insensitive' } },
        { email: { contains: q.query, mode: 'insensitive' } },
        { phone: { contains: q.query, mode: 'insensitive' } },
      ]
    }
    if (q.role !== 'all') where.role = q.role.toUpperCase() as any
    if (q.status === 'active') where.deletedAt = null
    if (q.status === 'suspended') where.deletedAt = { not: null }
    if (q.verificationStatus !== 'all') where.verification = { status: q.verificationStatus.toUpperCase() as any }

    const [total, items] = await Promise.all([
      app.prisma.user.count({ where }),
      app.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          verification: true,
          wallet: true,
          _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } }
        }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializeAdminUser)
    }
  })

  app.get('/admin/users/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }

    const user = await app.prisma.user.findUnique({
      where: { id },
      include: {
        verification: true,
        wallet: true,
        _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } }
      }
    })
    if (!user) throw app.httpErrors.notFound('用户不存在')

    const [recentPosts, recentNotes, recentWithdrawals] = await Promise.all([
      app.prisma.post.findMany({ where: { authorId: id }, orderBy: { updatedAt: 'desc' }, take: 5, include: { author: true, noteSources: true } }),
      app.prisma.note.findMany({ where: { ownerId: id }, orderBy: { updatedAt: 'desc' }, take: 5, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } }),
      app.prisma.withdrawalRequest.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 5, include: { user: true, bankAccount: true } }),
    ])

    return {
      profile: serializeAdminUser(user),
      recentPosts: recentPosts.map(serializePost),
      recentNotes: recentNotes.map(serializeNote),
      recentWithdrawals: recentWithdrawals.map(serializeWithdrawal),
    }
  })

  app.post('/admin/users/:id/status', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['suspend', 'activate']), reason: z.string().max(300).optional() }).parse(req.body)

    if (req.user?.sub === id && body.action === 'suspend') throw app.httpErrors.badRequest('不能冻结当前登录管理员')

    const existing = await app.prisma.user.findUnique({
      where: { id },
      include: { verification: true, wallet: true, _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } } }
    })
    if (!existing) throw app.httpErrors.notFound('用户不存在')

    const updated = await app.prisma.user.update({
      where: { id },
      data: { deletedAt: body.action === 'suspend' ? new Date() : null }
    })

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'user',
      entityId: id,
      action: body.action === 'suspend' ? 'ADMIN_USER_SUSPEND' : 'ADMIN_USER_ACTIVATE',
      payload: { reason: body.reason || null }
    })

    await notifyUser(
      app,
      id,
      body.action === 'suspend' ? '账号已被后台暂时冻结' : '账号已恢复使用',
      body.action === 'suspend'
        ? body.reason || '由于运营审核或风控处置，你的账号已被后台暂时冻结。'
        : body.reason || '你的账号已恢复使用，如有疑问可联系平台客服。',
      '/profile'
    )

    return {
      item: serializeAdminUser({
        ...existing,
        ...updated,
      })
    }
  })

  app.get('/admin/content/posts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      status: z.enum(['all', 'published', 'removed', 'hidden']).default('all'),
      type: z.enum(['all', 'article', 'video', 'question', 'announcement']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.PostWhereInput = {}
    if (q.query) {
      where.OR = [
        { title: { contains: q.query, mode: 'insensitive' } },
        { excerpt: { contains: q.query, mode: 'insensitive' } },
        { author: { username: { contains: q.query, mode: 'insensitive' } } },
        { author: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }
    if (q.status === 'published') {
      where.deletedAt = null
      where.visibility = { not: 'PRIVATE' }
    }
    if (q.status === 'removed') where.deletedAt = { not: null }
    if (q.status === 'hidden') {
      where.deletedAt = null
      where.visibility = 'PRIVATE'
    }
    if (q.type !== 'all') where.type = q.type.toUpperCase() as any

    const [total, items] = await Promise.all([
      app.prisma.post.count({ where }),
      app.prisma.post.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true, noteSources: true }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializePost)
    }
  })

  app.post('/admin/content/posts/:id/review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['approve', 'takedown', 'restore', 'feature', 'unfeature', 'hide', 'publish']), reason: z.string().max(300).optional() }).parse(req.body)

    const post = await app.prisma.post.findUnique({ where: { id }, include: { author: true, noteSources: true } })
    if (!post) throw app.httpErrors.notFound('内容不存在')

    const data: Prisma.PostUpdateInput = {}
    if (body.action === 'approve' || body.action === 'restore' || body.action === 'publish') {
      data.deletedAt = null
      if (body.action !== 'restore') {
        data.visibility = 'PUBLIC'
        data.publishedAt = post.publishedAt || new Date()
      }
    }
    if (body.action === 'takedown') data.deletedAt = new Date()
    if (body.action === 'hide') {
      data.deletedAt = null
      data.visibility = 'PRIVATE'
    }
    if (body.action === 'feature') data.featured = true
    if (body.action === 'unfeature') data.featured = false

    const updated = await app.prisma.post.update({ where: { id }, data, include: { author: true, noteSources: true } })

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'post',
      entityId: id,
      action: `ADMIN_POST_${body.action.toUpperCase()}`,
      payload: { reason: body.reason || null }
    })

    await notifyUser(
      app,
      post.authorId,
      `你的内容《${post.title}》状态已更新`,
      body.reason || `后台已对你的内容执行 ${body.action} 处理。`,
      `/post/${post.id}`,
      { action: body.action, sourceType: 'post' }
    )

    return { item: serializePost(updated) }
  })

  app.get('/admin/content/notes', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      status: z.enum(['all', 'published', 'private', 'pinned']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.NoteWhereInput = {}
    if (q.query) {
      where.OR = [
        { title: { contains: q.query, mode: 'insensitive' } },
        { contentMarkdown: { contains: q.query, mode: 'insensitive' } },
        { owner: { username: { contains: q.query, mode: 'insensitive' } } },
        { owner: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }
    if (q.status === 'published') where.isPublic = true
    if (q.status === 'private') where.isPublic = false
    if (q.status === 'pinned') where.pinned = true

    const [total, items] = await Promise.all([
      app.prisma.note.count({ where }),
      app.prisma.note.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializeNote)
    }
  })

  app.post('/admin/content/notes/:id/review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['approve', 'make_public', 'make_private', 'pin', 'unpin']), reason: z.string().max(300).optional() }).parse(req.body)

    const note = await app.prisma.note.findUnique({ where: { id }, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } })
    if (!note) throw app.httpErrors.notFound('笔记不存在')

    const data: Prisma.NoteUpdateInput = {}
    if (body.action === 'approve' || body.action === 'make_public') data.isPublic = true
    if (body.action === 'make_private') data.isPublic = false
    if (body.action === 'pin') data.pinned = true
    if (body.action === 'unpin') data.pinned = false

    const updated = await app.prisma.note.update({ where: { id }, data, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } })

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'note',
      entityId: id,
      action: `ADMIN_NOTE_${body.action.toUpperCase()}`,
      payload: { reason: body.reason || null }
    })

    await notifyUser(
      app,
      note.ownerId,
      `你的笔记《${note.title}》状态已更新`,
      body.reason || `后台已对你的笔记执行 ${body.action} 处理。`,
      '/note',
      { action: body.action, sourceType: 'note' }
    )

    return { item: serializeNote(updated) }
  })

  app.get('/admin/finance/verifications', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'verified', 'rejected', 'risk_review']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.UserVerificationWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { realName: { contains: q.query, mode: 'insensitive' } },
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.userVerification.count({ where }),
      app.prisma.userVerification.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true } })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeVerification) }
  })

  app.get('/admin/finance/bank-accounts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'active', 'rejected', 'disabled', 'risk_hold']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.BankAccountWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { bankName: { contains: q.query, mode: 'insensitive' } },
        { cardHolderName: { contains: q.query, mode: 'insensitive' } },
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.bankAccount.count({ where }),
      app.prisma.bankAccount.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true } })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeBankAccount) }
  })

  app.get('/admin/finance/withdrawals', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'under_review', 'approved', 'processing', 'success', 'rejected', 'failed', 'cancelled', 'risk_blocked']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.WithdrawalRequestWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
        { bankAccount: { bankName: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items, amount] = await Promise.all([
      app.prisma.withdrawalRequest.count({ where }),
      app.prisma.withdrawalRequest.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true, bankAccount: true } }),
      app.prisma.withdrawalRequest.aggregate({ _sum: { amount: true }, where }),
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      totalAmount: Number(amount._sum.amount || 0),
      items: items.map(serializeWithdrawal)
    }
  })

  app.post('/admin/finance/withdrawals/batch-review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      ids: z.array(z.string().min(1)).min(1).max(100),
      decision: z.enum(['approve', 'reject', 'process', 'success', 'fail', 'risk_block']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const requests = await app.prisma.withdrawalRequest.findMany({
      where: { id: { in: body.ids } },
      include: { user: true, bankAccount: true }
    })
    const map = new Map(requests.map((item) => [item.id, item]))

    const updatedItems: any[] = []
    for (const id of body.ids) {
      const request = map.get(id)
      if (!request) continue
      await applyWithdrawalDecision(app, request, req.user!.sub, body.decision, body.reason)
      const fresh = await app.prisma.withdrawalRequest.findUnique({ where: { id }, include: { user: true, bankAccount: true } })
      if (fresh) updatedItems.push(fresh)
      await createAuditLog(app, {
        actorId: req.user?.sub,
        entityType: 'withdrawal',
        entityId: id,
        action: `ADMIN_WITHDRAWAL_${body.decision.toUpperCase()}`,
        payload: { reason: body.reason || null }
      })
    }

    return {
      processed: updatedItems.length,
      decision: body.decision,
      items: updatedItems.map(serializeWithdrawal)
    }
  })

  app.get('/admin/orders', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'refunded']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.ServiceOrderWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { service: { title: { contains: q.query, mode: 'insensitive' } } },
        { buyer: { username: { contains: q.query, mode: 'insensitive' } } },
        { buyer: { nickname: { contains: q.query, mode: 'insensitive' } } },
        { seller: { username: { contains: q.query, mode: 'insensitive' } } },
        { seller: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.serviceOrder.count({ where }),
      app.prisma.serviceOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          service: true,
          buyer: true,
          seller: true,
        }
      })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeOrder) }
  })

  app.post('/admin/orders/:id/dispute', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({
      action: z.enum(['refund', 'extend_receipt', 'reject']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const order = await app.prisma.serviceOrder.findUnique({
      where: { id },
      include: { service: true, buyer: true, seller: true }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在')

    if (body.action === 'refund') {
      if (['COMPLETED', 'REFUNDED', 'CANCELLED'].includes(String(order.status))) {
        throw app.httpErrors.badRequest('当前订单状态不支持后台直接退款')
      }
      await app.prisma.$transaction(async (prismaTx) => {
        await prismaTx.serviceOrder.update({ where: { id }, data: { status: 'REFUNDED' } })
        await prismaTx.wallet.update({ where: { userId: order.buyerId }, data: { frozenCny: { decrement: order.amount } } })
        await prismaTx.transaction.updateMany({
          where: { userId: order.buyerId, kind: 'BUY', reference: id, status: 'PENDING' },
          data: { status: 'CANCELLED', description: `服务订单 ${id.slice(-8)} 已由管理员退款` }
        })
        await prismaTx.transaction.create({
          data: {
            userId: order.buyerId,
            kind: 'REFUND',
            amount: Number(order.amount),
            status: 'SUCCESS',
            description: `订单 ${id.slice(-8)} 管理员退款`,
            reference: id,
            metadata: { actorId: req.user?.sub, reason: body.reason || null }
          }
        })
        await prismaTx.settlementLedger.create({
          data: {
            userId: order.buyerId,
            serviceOrderId: id,
            kind: 'SERVICE_HOLD',
            amount: order.amount,
            direction: 'UNFREEZE',
            balanceDelta: Number(order.amount),
            description: `订单 ${id.slice(-8)} 纠纷退款，释放冻结资金`,
            metadata: { actorId: req.user?.sub, reason: body.reason || null, refund: true }
          }
        })
      })
    }

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'service_order',
      entityId: id,
      action: `ADMIN_ORDER_DISPUTE_${body.action.toUpperCase()}`,
      payload: { reason: body.reason || null, previousStatus: order.status }
    })

    await Promise.all([
      notifyUser(app, order.buyerId, `订单 ${id.slice(-8)} 纠纷处理结果`, body.reason || `平台已对订单执行 ${body.action} 处理。`, `/orders/${id}`),
      notifyUser(app, order.sellerId, `订单 ${id.slice(-8)} 纠纷处理结果`, body.reason || `平台已对订单执行 ${body.action} 处理。`, `/orders/${id}`),
    ])

    const fresh = await app.prisma.serviceOrder.findUnique({ where: { id }, include: { service: true, buyer: true, seller: true } })
    return { item: serializeOrder(fresh || order), resolution: body.action }
  })

  app.get('/admin/system/logs', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      entityType: z.string().trim().optional(),
      action: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.AuditLogWhereInput = {}
    if (q.entityType) where.entityType = q.entityType
    if (q.action) where.action = q.action

    const [total, items] = await Promise.all([
      app.prisma.auditLog.count({ where }),
      app.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { actor: true } })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((item) => ({
        id: item.id,
        entityType: item.entityType,
        entityId: item.entityId,
        action: item.action,
        visibility: item.visibility,
        payload: item.payload,
        createdAt: item.createdAt,
        actor: item.actor
          ? {
              id: item.actor.id,
              username: item.actor.username,
              nickname: item.actor.nickname,
              avatar: item.actor.avatar,
            }
          : null,
      }))
    }
  })

  app.get('/admin/system/monitor', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const [
      postgresReady,
      redisReady,
      activeUsers15m,
      sessionsActive,
      pendingAlerts,
      latestFailures,
    ] = await Promise.all([
      app.prisma.$queryRaw`SELECT 1`,
      app.redis.ping(),
      app.prisma.user.count({ where: { lastLoginAt: { gte: new Date(Date.now() - 15 * 60 * 1000) }, deletedAt: null } }),
      app.prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
      Promise.all([
        app.prisma.withdrawalRequest.count({ where: { status: 'RISK_BLOCKED' } }),
        app.prisma.bankAccount.count({ where: { status: 'RISK_HOLD' } }),
        app.prisma.userVerification.count({ where: { status: 'RISK_REVIEW' } }),
      ]),
      app.prisma.aiUsage.findMany({
        where: { status: { not: 'success' } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, provider: true, scene: true, status: true, errorMessage: true, createdAt: true, userId: true }
      })
    ])

    return {
      services: {
        postgres: postgresReady ? 'up' : 'down',
        redis: redisReady === 'PONG' ? 'up' : 'down',
      },
      usage: {
        activeUsers15m,
        sessionsActive,
      },
      alerts: {
        withdrawalsRiskBlocked: pendingAlerts[0],
        bankRiskHold: pendingAlerts[1],
        verificationRiskReview: pendingAlerts[2],
      },
      recentErrors: latestFailures,
      generatedAt: new Date().toISOString(),
    }
  })
}
