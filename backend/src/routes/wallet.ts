import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import crypto from 'node:crypto'
import { rateLimitCheck, redis } from '../db/redis.js'
import type { PaymentNotification } from '../services/payment-gateway.js'

/**
 * 在事务内对钱包行加行级锁（SELECT ... FOR UPDATE），返回最新余额。
 * 用于消除"读余额 → 校验 → 扣减"之间的并发竞态（防透支/超额）。
 * 钱包行不存在时返回 null（调用方需先确保 Wallet 行存在）。
 */
async function lockWalletForUpdate(
  prismaTx: Prisma.TransactionClient,
  userId: string
): Promise<{ cashCny: number; frozenCny: number; points: number } | null> {
  const rows = await prismaTx.$queryRaw<Array<{ cashCny: unknown; frozenCny: unknown; points: number }>>`
    SELECT "cashCny", "frozenCny", "points" FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE`
  if (!rows.length) return null
  return {
    cashCny: Number(rows[0].cashCny),
    frozenCny: Number(rows[0].frozenCny),
    points: Number(rows[0].points),
  }
}

/**
 * 统一支付通知处理：更新订单状态、充值钱包、赠送积分
 */
async function processPaymentNotification(app: FastifyInstance, notification: PaymentNotification): Promise<void> {
  const tx = await app.prisma.transaction.findUnique({ where: { id: notification.orderId } })
  if (!tx || tx.status !== 'PENDING') return

  // 金额二次校验：回调金额必须与下单金额一致，防止低价支付高价订单
  // 允许 ±0.01 浮点误差；不一致直接标记 FAILED 并记录审计
  if (notification.status === 'success') {
    const expected = Number(tx.amount)
    const paid = Number(notification.amount)
    if (!Number.isFinite(paid) || Math.abs(paid - expected) > 0.01) {
      app.log.error({
        orderId: notification.orderId,
        tradeNo: notification.tradeNo,
        channel: notification.channel,
        expected, paid,
      }, '[wallet.webhook] amount mismatch, marking transaction as FAILED')
      await app.prisma.transaction.update({
        where: { id: notification.orderId },
        data: {
          status: 'FAILED',
          metadata: {
            ...(tx.metadata as any || {}),
            failReason: 'amount_mismatch',
            expectedAmount: expected,
            actualAmount: paid,
            tradeNo: notification.tradeNo,
            channel: notification.channel,
          },
        },
      })
      return
    }
  }

  if (notification.status === 'success') {
    await app.prisma.$transaction(async (prismaTx) => {
      // 幂等核心：把订单从 PENDING 原子翻转为 SUCCESS，只有抢到这次翻转（count===1）
      // 才执行入账。支付方重试或并发回调时 count===0，直接跳过，杜绝重复充值。
      const flip = await prismaTx.transaction.updateMany({
        where: { id: notification.orderId, status: 'PENDING' },
        data: {
          status: 'SUCCESS',
          metadata: {
            ...(tx.metadata as any || {}),
            tradeNo: notification.tradeNo,
            channel: notification.channel,
            paidAt: new Date().toISOString(),
          }
        }
      })
      if (flip.count !== 1) return
      await prismaTx.wallet.upsert({
        where: { userId: tx.userId },
        create: { userId: tx.userId, cashCny: tx.amount },
        update: { cashCny: { increment: tx.amount } }
      })
      // 赠送积分：充值 ¥1 = 10 积分
      const pointsBonus = Math.floor(Number(tx.amount) * 10)
      if (pointsBonus > 0) {
        await prismaTx.user.update({
          where: { id: tx.userId },
          data: { points: { increment: pointsBonus } }
        })
        await prismaTx.wallet.update({
          where: { userId: tx.userId },
          data: { points: { increment: pointsBonus } }
        })
      }
    })
  } else {
    await app.prisma.transaction.update({
      where: { id: notification.orderId },
      data: { status: 'FAILED' }
    })
  }
}

function hashKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

function generateApiKey(): { raw: string; prefix: string } {
  const raw = 'kpbl_' + crypto.randomBytes(24).toString('base64url')
  return { raw, prefix: raw.slice(0, 10) + '...' }
}

function maskIdNumber(raw: string): string {
  const normalized = String(raw || '').trim()
  if (normalized.length <= 8) return normalized.slice(0, 2) + '****'
  return `${normalized.slice(0, 2)}********${normalized.slice(-4)}`
}

function maskCardNumber(raw: string): string {
  const digits = String(raw || '').replace(/\s+/g, '')
  if (digits.length <= 4) return digits
  return `**** **** **** ${digits.slice(-4)}`
}

function ensureAdmin(user: { role?: string } | null | undefined) {
  return ['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())
}

function serializeVerification(record: any) {
  if (!record) return null
  return {
    id: record.id,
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
  }
}

function serializeBankAccount(record: any) {
  return {
    id: record.id,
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
  }
}

function serializeWithdrawal(record: any) {
  return {
    id: record.id,
    amount: Number(record.amount),
    status: String(record.status || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    requestedAt: record.requestedAt,
    reviewedAt: record.reviewedAt,
    processedAt: record.processedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    failureReason: record.failureReason,
    bankAccount: record.bankAccount ? serializeBankAccount(record.bankAccount) : undefined,
    transactionId: record.transactionId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export const RewardBodySchema = z.object({
  targetType: z.enum(['post', 'video', 'model', 'dataset', 'skill', 'mcp', 'service', 'idea']),
  targetId: z.string().min(1),
  points: z.number().int().min(0).max(100000).default(0),
  amount: z.number().min(0).max(100000).default(0),
  message: z.string().max(120).optional(),
}).refine((value) => value.points > 0 || value.amount > 0, {
  message: '至少需要选择一种投币数值'
})

function rewardRefUrl(targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea', targetId: string) {
  switch (targetType) {
    case 'post':
      return `/post/${targetId}`
    case 'video':
      return `/video/${targetId}`
    case 'idea':
      return `/idea/${targetId}`
    case 'service':
      return `/plaza/services/${targetId}`
    default:
      return `/plaza/${targetType}/${targetId}`
  }
}

async function resolveRewardTarget(prisma: any, targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea', targetId: string) {
  switch (targetType) {
    case 'post': {
      const target = await prisma.post.findUnique({ where: { id: targetId }, select: { id: true, title: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.title, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'video': {
      const target = await prisma.video.findUnique({ where: { id: targetId }, select: { id: true, title: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.title, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'model': {
      const target = await prisma.model.findUnique({ where: { id: targetId }, select: { id: true, displayName: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.displayName, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'dataset': {
      const target = await prisma.dataset.findUnique({ where: { id: targetId }, select: { id: true, name: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.name, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'skill': {
      const target = await prisma.skill.findUnique({ where: { id: targetId }, select: { id: true, name: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.name, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'mcp': {
      const target = await prisma.mcpServer.findUnique({ where: { id: targetId }, select: { id: true, name: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.name, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'service': {
      const target = await prisma.service.findUnique({ where: { id: targetId }, select: { id: true, title: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.title, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
    case 'idea': {
      const target = await prisma.idea.findUnique({ where: { id: targetId }, select: { id: true, name: true, authorId: true } })
      return target ? { authorId: target.authorId, title: target.name, refUrl: rewardRefUrl(targetType, target.id) } : null
    }
  }
}

async function incrementRewardStats(prisma: any, targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea', targetId: string, points: number, amount: number) {
  const data = {
    rewardsCount: { increment: 1 },
    rewardPoints: { increment: points },
    rewardAmount: { increment: amount },
  }
  switch (targetType) {
    case 'post':
      return prisma.post.update({ where: { id: targetId }, data })
    case 'video':
      return prisma.video.update({ where: { id: targetId }, data })
    case 'model':
      return prisma.model.update({ where: { id: targetId }, data })
    case 'dataset':
      return prisma.dataset.update({ where: { id: targetId }, data })
    case 'skill':
      return prisma.skill.update({ where: { id: targetId }, data })
    case 'mcp':
      return prisma.mcpServer.update({ where: { id: targetId }, data })
    case 'service':
      return prisma.service.update({ where: { id: targetId }, data })
    case 'idea':
      return prisma.idea.update({ where: { id: targetId }, data })
  }
}

export function registerWalletRoutes(app: FastifyInstance) {

  // ── 钱包余额 ──────────────────────────────────────────────────────────────
  app.get('/wallet/balance', { preHandler: app.authenticate }, async (req) => {
    // 懒释放：本人名下任何已到期的付费专栏冻结收入，在查询余额时一并解锁
    try {
      const { releaseDueColumnPayouts } = await import('../services/column-subscription-settlement.js')
      await releaseDueColumnPayouts(app.prisma, { sellerId: req.user!.sub, limit: 50 })
    } catch { /* lazy release best-effort，失败不影响余额查询 */ }

    let wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    if (!wallet) {
      wallet = await app.prisma.wallet.create({ data: { userId: req.user!.sub } })
    }
    const user = await app.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { level: true, points: true }
    })
    return {
      points: wallet.points,
      cash: Number(wallet.cashCny),
      frozen: Number(wallet.frozenCny),
      available: Number(wallet.cashCny) - Number(wallet.frozenCny),
      currency: 'CNY',
      level: user?.level ?? 1,
      userPoints: user?.points ?? 0,
    }
  })

  // ── 交易记录 ──────────────────────────────────────────────────────────────
  app.get('/wallet/transactions', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({
      page: z.coerce.number().default(1),
      pageSize: z.coerce.number().max(100).default(20),
      kind: z.string().optional(),
    }).parse(req.query)
    const where: Prisma.TransactionWhereInput = { userId: req.user!.sub }
    if (q.kind) where.kind = q.kind.toUpperCase() as any
    const [total, list] = await Promise.all([
      app.prisma.transaction.count({ where }),
      app.prisma.transaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      })
    ])
    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      items: list.map((tx) => ({
        id: tx.id,
        kind: tx.kind.toLowerCase(),
        amount: Number(tx.amount),
        pointsDelta: tx.pointsDelta,
        status: tx.status.toLowerCase(),
        channel: tx.channel,
        description: tx.description,
        metadata: tx.metadata,
        createdAt: tx.createdAt,
      }))
    }
  })

  app.get('/wallet/verification', { preHandler: app.authenticate }, async (req) => {
    const verification = await app.prisma.userVerification.findUnique({ where: { userId: req.user!.sub } })
    return { item: serializeVerification(verification) }
  })

  app.post('/wallet/verification', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      realName: z.string().min(2).max(60),
      idNumber: z.string().min(6).max(32),
      idType: z.string().default('CN_ID'),
    }).parse(req.body)

    const verification = await app.prisma.userVerification.upsert({
      where: { userId: req.user!.sub },
      create: {
        userId: req.user!.sub,
        realName: body.realName,
        idType: body.idType,
        idNumberHash: hashKey(body.idNumber),
        idNumberMasked: maskIdNumber(body.idNumber),
        status: 'PENDING',
        reviewStatus: 'PENDING',
        riskDecision: 'PASS',
        submittedAt: new Date(),
      },
      update: {
        realName: body.realName,
        idType: body.idType,
        idNumberHash: hashKey(body.idNumber),
        idNumberMasked: maskIdNumber(body.idNumber),
        status: 'PENDING',
        reviewStatus: 'PENDING',
        riskDecision: 'PASS',
        rejectReason: null,
        riskReason: null,
        reviewedAt: null,
        reviewerId: null,
        submittedAt: new Date(),
      }
    })

    await app.prisma.verificationAuditLog.create({
      data: {
        userId: req.user!.sub,
        verificationId: verification.id,
        actorId: req.user!.sub,
        action: 'SUBMIT',
        toStatus: 'PENDING',
        payload: { idType: body.idType }
      }
    })

    return { item: serializeVerification(verification) }
  })

  app.get('/wallet/bank-accounts', { preHandler: app.authenticate }, async (req) => {
    const items = await app.prisma.bankAccount.findMany({
      where: { userId: req.user!.sub },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }]
    })
    return { items: items.map(serializeBankAccount) }
  })

  app.post('/wallet/bank-accounts', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      bankName: z.string().min(2).max(80),
      bankCode: z.string().max(32).optional(),
      cardNumber: z.string().min(8).max(40),
      cardHolderName: z.string().min(2).max(60),
      phoneReserved: z.string().min(6).max(30),
      isDefault: z.boolean().default(false),
    }).parse(req.body)

    const verification = await app.prisma.userVerification.findUnique({ where: { userId: req.user!.sub } })
    if (!verification || verification.status !== 'VERIFIED' || verification.reviewStatus !== 'APPROVED') {
      throw app.httpErrors.badRequest('请先完成实名验证并通过审核后再绑定银行卡')
    }
    if (verification.realName !== body.cardHolderName) {
      throw app.httpErrors.badRequest('持卡人姓名必须与实名信息一致')
    }

    // 银行预留手机号必须与账号绑定的手机号一致
    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { phone: true, phoneVerified: true } })
    if (!user?.phone) {
      throw app.httpErrors.badRequest('请先绑定手机号后再添加银行卡')
    }
    const normalizePhone = (p: string) => p.replace(/[\s\-+]/g, '').replace(/^86/, '')
    if (normalizePhone(body.phoneReserved) !== normalizePhone(user.phone)) {
      throw app.httpErrors.badRequest('银行预留手机号必须与账号绑定的手机号一致')
    }

    const existingCount = await app.prisma.bankAccount.count({ where: { userId: req.user!.sub } })
    if (body.isDefault || existingCount === 0) {
      await app.prisma.bankAccount.updateMany({ where: { userId: req.user!.sub }, data: { isDefault: false } })
    }

    const bankAccount = await app.prisma.bankAccount.create({
      data: {
        userId: req.user!.sub,
        verificationId: verification.id,
        bankName: body.bankName,
        bankCode: body.bankCode,
        cardHolderName: body.cardHolderName,
        cardNumberHash: hashKey(body.cardNumber),
        cardLast4: body.cardNumber.replace(/\s+/g, '').slice(-4),
        phoneReserved: body.phoneReserved,
        status: 'PENDING',
        riskDecision: 'PASS',
        isDefault: body.isDefault || existingCount === 0,
        verified: false,
        submittedAt: new Date(),
        metadata: { cardMasked: maskCardNumber(body.cardNumber) }
      }
    })

    await app.prisma.bankAccountAuditLog.create({
      data: {
        userId: req.user!.sub,
        bankAccountId: bankAccount.id,
        actorId: req.user!.sub,
        action: 'BIND_SUBMIT',
        toStatus: 'PENDING',
        payload: { bankName: body.bankName, cardMasked: maskCardNumber(body.cardNumber) }
      }
    })

    return { item: serializeBankAccount(bankAccount) }
  })

  app.post('/wallet/bank-accounts/:id/default', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const account = await app.prisma.bankAccount.findFirst({ where: { id, userId: req.user!.sub, status: 'ACTIVE' } })
    if (!account) throw app.httpErrors.notFound('银行卡不存在或未审核通过')

    await app.prisma.$transaction(async (prismaTx) => {
      await prismaTx.bankAccount.updateMany({ where: { userId: req.user!.sub }, data: { isDefault: false } })
      await prismaTx.bankAccount.update({ where: { id }, data: { isDefault: true } })
      await prismaTx.bankAccountAuditLog.create({
        data: {
          userId: req.user!.sub,
          bankAccountId: id,
          actorId: req.user!.sub,
          action: 'SET_DEFAULT',
          toStatus: 'ACTIVE',
        }
      })
    })

    const updated = await app.prisma.bankAccount.findUnique({ where: { id } })
    return { item: serializeBankAccount(updated) }
  })

  app.post('/wallet/bank-accounts/:id/disable', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const account = await app.prisma.bankAccount.findFirst({ where: { id, userId: req.user!.sub } })
    if (!account) throw app.httpErrors.notFound('银行卡不存在')

    const activeWithdraw = await app.prisma.withdrawalRequest.count({
      where: {
        bankAccountId: id,
        status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'RISK_BLOCKED'] }
      }
    })
    if (activeWithdraw > 0) throw app.httpErrors.badRequest('该银行卡仍有关联中的提现申请，暂不能停用')

    const updated = await app.prisma.bankAccount.update({
      where: { id },
      data: { status: 'DISABLED', verified: false, isDefault: false }
    })
    await app.prisma.bankAccountAuditLog.create({
      data: {
        userId: req.user!.sub,
        bankAccountId: id,
        actorId: req.user!.sub,
        action: 'DISABLE',
        fromStatus: account.status,
        toStatus: 'DISABLED',
      }
    })
    return { item: serializeBankAccount(updated) }
  })

  app.get('/wallet/withdrawals', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({
      page: z.coerce.number().default(1),
      pageSize: z.coerce.number().max(100).default(20),
    }).parse(req.query)
    const [total, items] = await Promise.all([
      app.prisma.withdrawalRequest.count({ where: { userId: req.user!.sub } }),
      app.prisma.withdrawalRequest.findMany({
        where: { userId: req.user!.sub },
        include: { bankAccount: true },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      })
    ])
    return { total, page: q.page, pageSize: q.pageSize, items: items.map(serializeWithdrawal) }
  })

  // ── 充值（创建支付订单）──────────────────────────────────────────────────
  app.post('/wallet/topup', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      amount: z.number().positive().max(100000),
      channel: z.enum(['alipay', 'wechat', 'stripe'])
    }).parse(req.body)

    const reference = 'kpbl_topup_' + Date.now().toString(36)
    const transaction = await app.prisma.transaction.create({
      data: {
        userId: req.user!.sub,
        kind: 'TOPUP',
        amount: body.amount,
        channel: body.channel,
        description: `充值 ¥${body.amount}`,
        status: 'PENDING',
        reference,
      }
    })
    // 调用真实支付网关创建支付订单
    const { createPayment } = await import('../services/payment-gateway.js')
    const paymentResult = await createPayment(
      body.channel,
      transaction.id,
      body.amount,
      `Kapibala 充值 ¥${body.amount}`
    )

    return {
      orderId: transaction.id,
      reference,
      payUrl: paymentResult.payUrl,
      expireAt: paymentResult.expireAt,
    }
  })

  // ── 支付宝异步通知回调 ─────────────────────────────────────────────────────
  app.post('/wallet/topup/notify/alipay', async (req) => {
    const { parseAlipayNotification } = await import('../services/payment-gateway.js')
    const notification = parseAlipayNotification(req.body as Record<string, string>)
    if (!notification) return 'fail'
    await processPaymentNotification(app, notification)
    return 'success'
  })

  // ── 微信支付异步通知回调 ───────────────────────────────────────────────────
  app.post('/wallet/topup/notify/wechat', {
    config: { rawBody: true }
  } as any, async (req, reply: any) => {
    const { parseWechatPayNotification } = await import('../services/payment-gateway.js')
    const rawBody = (req as any).rawBody || JSON.stringify(req.body)
    const headers = req.headers as Record<string, string>
    const wechatPayCert = process.env.WECHAT_PAY_PLATFORM_CERT || ''
    if (!wechatPayCert) {
      reply.code(500).send({ code: 'FAIL', message: '微信支付平台证书未配置' })
      return
    }
    const notification = parseWechatPayNotification(headers, rawBody, wechatPayCert)
    if (!notification) {
      reply.code(400).send({ code: 'FAIL', message: '验签失败' })
      return
    }
    await processPaymentNotification(app, notification)
    reply.code(200).send({ code: 'SUCCESS', message: '' })
  })

  // ── Stripe Webhook 回调 ────────────────────────────────────────────────────
  app.post('/wallet/topup/notify/stripe', {
    config: { rawBody: true }
  } as any, async (req, reply: any) => {
    const { parseStripeWebhook } = await import('../services/payment-gateway.js')
    const rawBody = (req as any).rawBody || JSON.stringify(req.body)
    const signature = req.headers['stripe-signature'] as string || ''
    const notification = parseStripeWebhook(rawBody, signature)
    if (!notification) {
      reply.code(400).send({ error: 'Invalid signature' })
      return
    }
    await processPaymentNotification(app, notification)
    reply.code(200).send({ received: true })
  })

  // ── 统一投币 ───────────────────────────────────────────────────────────────
  app.post('/wallet/reward', { preHandler: app.authenticate }, async (req) => {
    const body = RewardBodySchema.parse(req.body)
    const senderId = req.user!.sub
    const target = await resolveRewardTarget(app.prisma, body.targetType, body.targetId)
    if (!target) throw app.httpErrors.notFound('目标内容不存在')
    if (target.authorId === senderId) throw app.httpErrors.badRequest('不能给自己投币')

    // Per-user rate limit (防止短时间连点刷屏扣钱)
    const globalGate = await rateLimitCheck(`rl:reward:user:${senderId}`, 20, 60).catch(() => ({ allowed: true, current: 0 }))
    if (!globalGate.allowed) {
      throw app.httpErrors.tooManyRequests('操作过于频繁，请稍后再试')
    }

    // Same-target de-dup: 同一用户向同一目标 3 秒内只能投一次，防止双击
    const dupKey = `rl:reward:pair:${senderId}:${body.targetType}:${body.targetId}`
    const setResult = await redis.set(dupKey, '1', 'EX', 3, 'NX').catch(() => 'OK')
    if (setResult !== 'OK') {
      throw app.httpErrors.tooManyRequests('请勿重复投币')
    }

    const rewardSummary = await app.prisma.$transaction(async (prismaTx) => {
      await prismaTx.wallet.upsert({
        where: { userId: senderId },
        create: { userId: senderId },
        update: {},
      })
      // 行锁后再读取权威余额做校验，避免并发打赏读到旧值导致透支
      const locked = await lockWalletForUpdate(prismaTx, senderId)
      const availableCash = locked ? locked.cashCny - locked.frozenCny : 0
      const currentPoints = locked ? locked.points : 0
      if (currentPoints < body.points) throw app.httpErrors.badRequest('投币余额不足')
      if (availableCash < body.amount) throw app.httpErrors.badRequest('可用现金余额不足')

      if (body.points > 0) {
        await prismaTx.wallet.update({ where: { userId: senderId }, data: { points: { decrement: body.points } } })
        await prismaTx.user.update({ where: { id: senderId }, data: { points: { decrement: body.points } } })
      }
      if (body.amount > 0) {
        await prismaTx.wallet.update({ where: { userId: senderId }, data: { cashCny: { decrement: body.amount } } })
      }

      await prismaTx.wallet.upsert({
        where: { userId: target.authorId },
        create: { userId: target.authorId, points: body.points, cashCny: body.amount },
        update: { points: { increment: body.points }, cashCny: { increment: body.amount } },
      })
      if (body.points > 0) {
        await prismaTx.user.update({ where: { id: target.authorId }, data: { points: { increment: body.points } } })
      }

      const senderTx = await prismaTx.transaction.create({
        data: {
          userId: senderId,
          kind: 'REWARD',
          amount: -body.amount,
          pointsDelta: -body.points,
          status: 'SUCCESS',
          description: `向《${target.title}》投币`,
          metadata: { targetType: body.targetType, targetId: body.targetId, receiverId: target.authorId, message: body.message ?? null },
        }
      })

      await prismaTx.transaction.create({
        data: {
          userId: target.authorId,
          kind: 'SELL',
          amount: body.amount,
          pointsDelta: body.points,
          status: 'SUCCESS',
          description: `《${target.title}》收到投币`,
          metadata: { targetType: body.targetType, targetId: body.targetId, senderId, message: body.message ?? null },
        }
      })

      const reward = await prismaTx.rewardRecord.create({
        data: {
          transactionId: senderTx.id,
          senderId,
          receiverId: target.authorId,
          targetType: body.targetType.toUpperCase() as any,
          targetId: body.targetId,
          amount: body.amount,
          points: body.points,
          message: body.message,
        }
      })

      await incrementRewardStats(prismaTx, body.targetType, body.targetId, body.points, body.amount)

      await prismaTx.notification.create({
        data: {
          userId: target.authorId,
          type: 'REWARD',
          title: '收到新的投币',
          body: `《${target.title}》获得 ${body.points > 0 ? `${body.points} 枚币` : ''}${body.points > 0 && body.amount > 0 ? ' 与 ' : ''}${body.amount > 0 ? `¥${body.amount.toFixed(2)}` : ''}`,
          refUrl: target.refUrl,
        }
      })

      const senderBalance = await prismaTx.wallet.findUnique({ where: { userId: senderId } })
      return {
        reward,
        senderBalance,
        refUrl: target.refUrl,
      }
    })

    return {
      ok: true,
      rewardId: rewardSummary.reward.id,
      wallet: {
        points: rewardSummary.senderBalance?.points ?? 0,
        cash: Number(rewardSummary.senderBalance?.cashCny ?? 0),
        frozen: Number(rewardSummary.senderBalance?.frozenCny ?? 0),
      },
      refUrl: rewardSummary.refUrl,
    }
  })

  app.get('/wallet/rewards', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({
      role: z.enum(['sent', 'received']).default('sent'),
      page: z.coerce.number().default(1),
      pageSize: z.coerce.number().max(100).default(20),
    }).parse(req.query)
    const where = q.role === 'sent'
      ? { senderId: req.user!.sub }
      : { receiverId: req.user!.sub }

    const [total, items] = await Promise.all([
      app.prisma.rewardRecord.count({ where }),
      app.prisma.rewardRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          sender: { select: { id: true, nickname: true, avatar: true } },
          receiver: { select: { id: true, nickname: true, avatar: true } },
        }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      items: items.map((item) => ({
        id: item.id,
        targetType: item.targetType.toLowerCase(),
        targetId: item.targetId,
        amount: Number(item.amount),
        points: item.points,
        message: item.message,
        sender: item.sender,
        receiver: item.receiver,
        createdAt: item.createdAt,
        refUrl: rewardRefUrl(item.targetType.toLowerCase() as any, item.targetId),
      }))
    }
  })

  // ── 提现申请 ──────────────────────────────────────────────────────────────
  app.post('/wallet/withdraw', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      amount: z.number().positive().max(50000),
      bankAccountId: z.string().min(1),
    }).parse(req.body)

    // 前置检查：手机号绑定
    const currentUser = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { phone: true, phoneVerified: true } })
    if (!currentUser?.phone) {
      throw app.httpErrors.badRequest('提现前必须先绑定手机号')
    }

    // 前置检查：实名认证
    const verification = await app.prisma.userVerification.findUnique({ where: { userId: req.user!.sub } })
    if (!verification || verification.status !== 'VERIFIED' || verification.reviewStatus !== 'APPROVED') {
      throw app.httpErrors.badRequest('提现前必须先完成实名验证并通过审核')
    }

    const bankAccount = await app.prisma.bankAccount.findFirst({
      where: { id: body.bankAccountId, userId: req.user!.sub }
    })
    if (!bankAccount) throw app.httpErrors.notFound('银行卡不存在')
    if (bankAccount.status !== 'ACTIVE' || !bankAccount.verified) {
      throw app.httpErrors.badRequest('仅支持使用审核通过的银行卡提现')
    }

    if (body.amount < 10) throw app.httpErrors.badRequest('最低提现金额为 ¥10')

    const result = await app.prisma.$transaction(async (prismaTx) => {
      // 行锁后在事务内校验可用余额，避免并发提现/打赏读到旧值导致超额冻结
      const locked = await lockWalletForUpdate(prismaTx, req.user!.sub)
      const available = locked ? locked.cashCny - locked.frozenCny : 0
      if (available < body.amount) throw app.httpErrors.badRequest('可用余额不足')
      await prismaTx.wallet.update({
        where: { userId: req.user!.sub },
        data: { frozenCny: { increment: body.amount } }
      })
      const transaction = await prismaTx.transaction.create({
        data: {
          userId: req.user!.sub,
          kind: 'WITHDRAW',
          amount: -body.amount,
          status: 'PENDING',
          description: `提现 ¥${body.amount}`,
          metadata: { bankAccountId: bankAccount.id, bankName: bankAccount.bankName, cardLast4: bankAccount.cardLast4 },
        }
      })
      const withdrawal = await prismaTx.withdrawalRequest.create({
        data: {
          userId: req.user!.sub,
          bankAccountId: bankAccount.id,
          transactionId: transaction.id,
          amount: body.amount,
          status: 'PENDING',
          riskDecision: 'PASS',
          requestedAt: new Date(),
          metadata: { bankName: bankAccount.bankName, cardLast4: bankAccount.cardLast4 }
        },
        include: { bankAccount: true }
      })
      await prismaTx.withdrawalReviewAction.create({
        data: {
          withdrawalRequestId: withdrawal.id,
          actorId: req.user!.sub,
          action: 'SUBMIT',
          toStatus: 'PENDING',
        }
      })
      await prismaTx.settlementLedger.create({
        data: {
          userId: req.user!.sub,
          withdrawalId: withdrawal.id,
          transactionId: transaction.id,
          kind: 'WITHDRAW_FREEZE',
          amount: body.amount,
          direction: 'DEBIT',
          balanceDelta: -body.amount,
          description: `提现申请冻结 ¥${body.amount}`,
          metadata: { bankAccountId: bankAccount.id, cardLast4: bankAccount.cardLast4 }
        }
      })
      return { transaction, withdrawal }
    })

    return {
      orderId: result.transaction.id,
      withdrawalId: result.withdrawal.id,
      message: '提现申请已提交，待平台审核后处理',
      item: serializeWithdrawal(result.withdrawal)
    }
  })

  app.post('/wallet/review/verification/:userId', { preHandler: app.authenticate }, async (req) => {
    if (!ensureAdmin(req.user)) throw app.httpErrors.forbidden('仅管理员可审核实名信息')
    const { userId } = req.params as { userId: string }
    const body = z.object({
      decision: z.enum(['approve', 'reject', 'risk_review']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const verification = await app.prisma.userVerification.findUnique({ where: { userId } })
    if (!verification) throw app.httpErrors.notFound('实名信息不存在')
    const toStatus = body.decision === 'approve' ? 'VERIFIED' : body.decision === 'reject' ? 'REJECTED' : 'RISK_REVIEW'
    const reviewStatus = body.decision === 'approve' ? 'APPROVED' : 'REJECTED'
    const updated = await app.prisma.userVerification.update({
      where: { userId },
      data: {
        status: toStatus as any,
        reviewStatus: reviewStatus as any,
        riskDecision: body.decision === 'risk_review' ? 'REVIEW' : 'PASS',
        reviewedAt: new Date(),
        reviewerId: req.user!.sub,
        rejectReason: body.decision === 'reject' ? body.reason ?? '审核未通过' : null,
        riskReason: body.decision === 'risk_review' ? body.reason ?? '进入风险复核' : null,
      }
    })
    await app.prisma.verificationAuditLog.create({
      data: {
        userId,
        verificationId: updated.id,
        actorId: req.user!.sub,
        action: `REVIEW_${body.decision.toUpperCase()}`,
        fromStatus: verification.status,
        toStatus,
        reason: body.reason,
      }
    })
    return { item: serializeVerification(updated) }
  })

  app.post('/wallet/review/bank-accounts/:id', { preHandler: app.authenticate }, async (req) => {
    if (!ensureAdmin(req.user)) throw app.httpErrors.forbidden('仅管理员可审核银行卡')
    const { id } = req.params as { id: string }
    const body = z.object({
      decision: z.enum(['approve', 'reject', 'risk_hold']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const account = await app.prisma.bankAccount.findUnique({ where: { id } })
    if (!account) throw app.httpErrors.notFound('银行卡不存在')
    const status = body.decision === 'approve' ? 'ACTIVE' : body.decision === 'reject' ? 'REJECTED' : 'RISK_HOLD'
    const updated = await app.prisma.bankAccount.update({
      where: { id },
      data: {
        status: status as any,
        verified: body.decision === 'approve',
        riskDecision: body.decision === 'risk_hold' ? 'REVIEW' : 'PASS',
        reviewedAt: new Date(),
        reviewerId: req.user!.sub,
        rejectReason: body.decision === 'reject' ? body.reason ?? '银行卡审核未通过' : null,
        riskReason: body.decision === 'risk_hold' ? body.reason ?? '银行卡进入风控冻结' : null,
      }
    })
    await app.prisma.bankAccountAuditLog.create({
      data: {
        userId: account.userId,
        bankAccountId: id,
        actorId: req.user!.sub,
        action: `REVIEW_${body.decision.toUpperCase()}`,
        fromStatus: account.status,
        toStatus: status,
        reason: body.reason,
      }
    })
    return { item: serializeBankAccount(updated) }
  })

  app.post('/wallet/review/withdrawals/:id', { preHandler: app.authenticate }, async (req) => {
    if (!ensureAdmin(req.user)) throw app.httpErrors.forbidden('仅管理员可审核提现申请')
    const { id } = req.params as { id: string }
    const body = z.object({
      decision: z.enum(['approve', 'reject', 'process', 'success', 'fail', 'risk_block']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const request = await app.prisma.withdrawalRequest.findUnique({
      where: { id },
      include: { bankAccount: true, transaction: true }
    })
    if (!request) throw app.httpErrors.notFound('提现申请不存在')

    const result = await app.prisma.$transaction(async (prismaTx) => {
      // 行锁 + 重新读取状态：防止并发/重复审核导致重复扣款或重复释放冻结。
      // 处于终态的申请一律拒绝再次操作（资金已经一次性扣减或释放）。
      const lockRows = await prismaTx.$queryRaw<Array<{ status: string }>>`
        SELECT "status" FROM "WithdrawalRequest" WHERE "id" = ${id} FOR UPDATE`
      const currentStatus = lockRows[0]?.status
      const TERMINAL_WITHDRAW_STATUSES = ['SUCCESS', 'REJECTED', 'FAILED', 'CANCELLED']
      if (!currentStatus || TERMINAL_WITHDRAW_STATUSES.includes(currentStatus)) {
        throw app.httpErrors.conflict('该提现申请已处理，请勿重复操作')
      }
      if (body.decision === 'approve') {
        const updated = await prismaTx.withdrawalRequest.update({
          where: { id },
          data: { status: 'APPROVED', reviewedAt: new Date(), reviewerId: req.user!.sub, rejectReason: null, riskReason: null }
        })
        await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: id, actorId: req.user!.sub, action: 'APPROVE', fromStatus: request.status, toStatus: 'APPROVED', reason: body.reason } })
        return updated
      }

      if (body.decision === 'process') {
        const updated = await prismaTx.withdrawalRequest.update({
          where: { id },
          data: { status: 'PROCESSING', reviewedAt: request.reviewedAt ?? new Date(), reviewerId: request.reviewerId ?? req.user!.sub, processedAt: new Date() }
        })
        await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: id, actorId: req.user!.sub, action: 'PROCESS', fromStatus: request.status, toStatus: 'PROCESSING', reason: body.reason } })
        return updated
      }

      if (body.decision === 'success') {
        const updated = await prismaTx.withdrawalRequest.update({
          where: { id },
          data: { status: 'SUCCESS', processedAt: new Date(), reviewerId: request.reviewerId ?? req.user!.sub }
        })
        if (request.transactionId) {
          await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: 'SUCCESS' } })
        }
        await prismaTx.wallet.update({
          where: { userId: request.userId },
          data: { frozenCny: { decrement: request.amount }, cashCny: { decrement: request.amount } }
        })
        await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: id, actorId: req.user!.sub, action: 'SUCCESS', fromStatus: request.status, toStatus: 'SUCCESS', reason: body.reason } })
        await prismaTx.settlementLedger.create({
          data: {
            userId: request.userId,
            withdrawalId: id,
            transactionId: request.transactionId,
            kind: 'WITHDRAW_SUCCESS',
            amount: request.amount,
            direction: 'DEBIT',
            balanceDelta: -request.amount,
            description: `提现成功 ¥${Number(request.amount).toFixed(2)}`,
            metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount.cardLast4 }
          }
        })
        return updated
      }

      if (body.decision === 'risk_block') {
        const updated = await prismaTx.withdrawalRequest.update({
          where: { id },
          data: { status: 'RISK_BLOCKED', riskDecision: 'REVIEW', riskReason: body.reason ?? '提现触发风险拦截', reviewerId: req.user!.sub, reviewedAt: new Date() }
        })
        await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: id, actorId: req.user!.sub, action: 'RISK_BLOCK', fromStatus: request.status, toStatus: 'RISK_BLOCKED', reason: body.reason } })
        return updated
      }

      await prismaTx.wallet.update({
        where: { userId: request.userId },
        data: { frozenCny: { decrement: request.amount } }
      })
      if (request.transactionId) {
        await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: body.decision === 'reject' ? 'CANCELLED' : 'FAILED' } })
      }
      const updated = await prismaTx.withdrawalRequest.update({
        where: { id },
        data: {
          status: body.decision === 'reject' ? 'REJECTED' : 'FAILED',
          reviewedAt: new Date(),
          reviewerId: req.user!.sub,
          rejectReason: body.decision === 'reject' ? body.reason ?? '提现审核拒绝' : null,
          failureReason: body.decision === 'fail' ? body.reason ?? '出款失败' : null,
        }
      })
      await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: id, actorId: req.user!.sub, action: body.decision === 'reject' ? 'REJECT' : 'FAIL', fromStatus: request.status, toStatus: body.decision === 'reject' ? 'REJECTED' : 'FAILED', reason: body.reason } })
      await prismaTx.settlementLedger.create({
        data: {
          userId: request.userId,
          withdrawalId: id,
          transactionId: request.transactionId,
          kind: 'WITHDRAW_REVERT',
          amount: request.amount,
          direction: 'CREDIT',
          balanceDelta: request.amount,
          description: body.decision === 'reject' ? '提现审核驳回，释放冻结金额' : '提现失败，释放冻结金额',
          metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount.cardLast4 }
        }
      })
      return updated
    })

    const updated = await app.prisma.withdrawalRequest.findUnique({ where: { id }, include: { bankAccount: true } })
    return { item: serializeWithdrawal(updated ?? result) }
  })

  const RouteConfigItemSchema = z.object({
    id: z.string(),
    sceneKey: z.string(),
    title: z.string(),
    description: z.string(),
    icon: z.string(),
    primaryModel: z.string(),
    backupModel: z.string(),
    priority: z.enum(['高', '均衡', '低成本']),
    retryCount: z.number().int().min(0).max(5),
    enabled: z.boolean(),
    requestsToday: z.number().int().min(0).default(0),
    successRate: z.number().min(0).max(100).default(99),
    avgLatencyMs: z.number().min(0).default(0),
    costPerRequestCny: z.number().min(0).optional(),
  })

  function defaultRouteConfigs() {
    return [
      {
        id: 'scene-note-helper',
        sceneKey: 'note-helper',
        title: '笔记编辑器·续写',
        description: '实时补全、段落续写',
        icon: '🖍️',
        primaryModel: 'DeepSeek-V3 (推荐)',
        backupModel: 'GPT-4o-mini',
        priority: '高',
        retryCount: 2,
        enabled: true,
        requestsToday: 342,
        successRate: 99.7,
        avgLatencyMs: 800,
        costPerRequestCny: 0.002,
      },
      {
        id: 'scene-square-qa',
        sceneKey: 'square-qa',
        title: '广场问答助手',
        description: '深度问答、技术解答',
        icon: '💬',
        primaryModel: 'GPT-4o',
        backupModel: 'DeepSeek-V3',
        priority: '均衡',
        retryCount: 1,
        enabled: true,
        requestsToday: 188,
        successRate: 98.6,
        avgLatencyMs: 1400,
        costPerRequestCny: 0.014,
      },
      {
        id: 'scene-code-review',
        sceneKey: 'code-review',
        title: '代码生成/审查',
        description: '代码补全、Bug 分析',
        icon: '💻',
        primaryModel: 'Claude 3.5',
        backupModel: 'DeepSeek-V3',
        priority: '高',
        retryCount: 2,
        enabled: true,
        requestsToday: 96,
        successRate: 98.9,
        avgLatencyMs: 1100,
        costPerRequestCny: 0.009,
      },
      {
        id: 'scene-summary-translate',
        sceneKey: 'summary-translate',
        title: 'AI 摘要/翻译',
        description: '文档提炼、多语言翻译',
        icon: '✦',
        primaryModel: 'Qwen2.5-7B',
        backupModel: 'DeepSeek-V3',
        priority: '低成本',
        retryCount: 1,
        enabled: true,
        requestsToday: 64,
        successRate: 99.1,
        avgLatencyMs: 920,
        costPerRequestCny: 0.001,
      },
      {
        id: 'scene-latex',
        sceneKey: 'latex',
        title: '文章 LaTeX 公式',
        description: '数学公式生成与渲染',
        icon: '📄',
        primaryModel: 'GPT-4o',
        backupModel: 'Claude 3.5',
        priority: '均衡',
        retryCount: 1,
        enabled: true,
        requestsToday: 28,
        successRate: 99.4,
        avgLatencyMs: 780,
        costPerRequestCny: 0.008,
      }
    ]
  }

  function serializeApiKey(k: any) {
    const quotaTokens = Number(k.quotaTokens || 0)
    const usedTokens = Number(k.usedTokens || 0)
    const unlimitedQuota = Boolean(k.unlimitedQuota)
    const remainingTokens = unlimitedQuota ? null : (quotaTokens > 0 ? Math.max(quotaTokens - usedTokens, 0) : null)
    const expired = Boolean(k.expiresAt && new Date(k.expiresAt).getTime() < Date.now())
    const status = !k.enabled ? 'disabled' : expired ? 'expired' : remainingTokens !== null && remainingTokens <= 0 ? 'throttled' : 'active'
    return {
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      provider: k.provider,
      groupName: k.groupName,
      quotaTokens,
      usedTokens,
      remainingTokens,
      unlimitedQuota,
      rateLimitPerMin: k.rateLimitPerMin,
      balanceUsd: Number(k.balanceUsd || 0),
      enabled: k.enabled,
      status,
      expiresAt: k.expiresAt,
      lastUsedAt: k.lastUsedAt,
      lastErrorMessage: k.lastErrorMessage,
      createdAt: k.createdAt,
      revealHint: '仅支持显示前缀，请妥善保管明文 Key',
    }
  }

  async function getOrCreateApiConfig(userId: string) {
    return app.prisma.apiConfig.upsert({
      where: { userId },
      create: {
        userId,
        quotaEnabled: true,
        dailyLimitTokens: 50000,
        monthlyLimitTokens: 500000,
        alertThresholds: [80, 90],
        notifyInApp: true,
        notifyEmail: false,
        notifyWebhook: false,
        routeConfigs: defaultRouteConfigs() as any,
      },
      update: {},
    })
  }

  async function getQuotaUsage(userId: string) {
    const now = new Date()
    const dayStart = new Date(now)
    dayStart.setHours(0, 0, 0, 0)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const [dailyRows, monthlyRows] = await Promise.all([
      app.prisma.aiUsage.findMany({ where: { userId, createdAt: { gte: dayStart } }, select: { totalTokens: true, inputTokens: true, outputTokens: true } }),
      app.prisma.aiUsage.findMany({ where: { userId, createdAt: { gte: monthStart } }, select: { totalTokens: true, inputTokens: true, outputTokens: true } }),
    ])
    const sumTokens = (rows: Array<{ totalTokens: number; inputTokens: number; outputTokens: number }>) =>
      rows.reduce((sum, item) => sum + Number(item.totalTokens || item.inputTokens + item.outputTokens || 0), 0)
    return {
      dailyUsedTokens: sumTokens(dailyRows),
      monthlyUsedTokens: sumTokens(monthlyRows),
    }
  }

  async function buildAiUsageOverview(userId: string, days: number) {
    const since = new Date(Date.now() - days * 86400_000)
    const usage = await app.prisma.aiUsage.findMany({
      where: { userId, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    })

    const byDay: Record<string, { tokens: number; requests: number; costCny: number }> = {}
    const providerStats: Record<string, { tokens: number; requests: number; costCny: number }> = {}
    const sceneStats: Record<string, number> = {}
    const statusStats: Record<string, number> = {}
    let totalTokens = 0
    let totalRequests = 0
    let totalCostCny = 0
    let totalLatency = 0
    let latencyCount = 0

    for (const item of usage) {
      const day = item.createdAt.toISOString().slice(0, 10)
      const providerKey = item.provider || 'unknown'
      const sceneKey = item.scene || 'default'
      const statusKey = item.status || 'success'
      const itemTokens = item.totalTokens || item.inputTokens + item.outputTokens || 0
      const itemCost = Number(item.costCny || 0)

      if (!byDay[day]) byDay[day] = { tokens: 0, requests: 0, costCny: 0 }
      if (!providerStats[providerKey]) providerStats[providerKey] = { tokens: 0, requests: 0, costCny: 0 }
      byDay[day].tokens += itemTokens
      byDay[day].requests += 1
      byDay[day].costCny += itemCost
      providerStats[providerKey].tokens += itemTokens
      providerStats[providerKey].requests += 1
      providerStats[providerKey].costCny += itemCost
      sceneStats[sceneKey] = (sceneStats[sceneKey] || 0) + 1
      statusStats[statusKey] = (statusStats[statusKey] || 0) + 1
      totalTokens += itemTokens
      totalRequests += 1
      totalCostCny += itemCost
      if (typeof item.latencyMs === 'number' && item.latencyMs > 0) {
        totalLatency += item.latencyMs
        latencyCount += 1
      }
    }

    // 补全完整日期范围（从 since 到今天），没有数据的日期补零
    const dailyFull: Array<{ date: string; tokens: number; requests: number; costCny: number }> = []
    const cursor = new Date(since)
    cursor.setHours(0, 0, 0, 0)
    const today = new Date()
    today.setHours(23, 59, 59, 999)
    while (cursor <= today) {
      const dateStr = cursor.toISOString().slice(0, 10)
      const stat = byDay[dateStr]
      dailyFull.push({
        date: dateStr,
        tokens: stat?.tokens || 0,
        requests: stat?.requests || 0,
        costCny: stat ? Math.round(stat.costCny * 10000) / 10000 : 0,
      })
      cursor.setDate(cursor.getDate() + 1)
    }

    const apiKeys = await app.prisma.apiKey.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
    return {
      totalTokens,
      totalRequests,
      totalCostCny: Math.round(totalCostCny * 10000) / 10000,
      avgLatencyMs: latencyCount ? Math.round(totalLatency / latencyCount) : 0,
      daily: dailyFull,
      providerStats: Object.entries(providerStats).map(([provider, stat]) => ({
        provider,
        tokens: stat.tokens,
        requests: stat.requests,
        costCny: Math.round(stat.costCny * 10000) / 10000,
      })),
      sceneStats: Object.entries(sceneStats).map(([scene, count]) => ({ scene, count })),
      statusStats: Object.entries(statusStats).map(([status, count]) => ({ status, count })),
      apiKeys: apiKeys.map(serializeApiKey),
    }
  }

  async function buildApiMarket() {
    // 从数据库动态读取，如果数据库为空则回退到默认数据
    let items: any[] = []
    try {
      const dbItems = await app.prisma.aiMarketModel.findMany({
        where: { status: { not: 'offline' } },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      })
      if (dbItems.length > 0) {
        items = dbItems.map((m) => {
          const feeRate = (m as any).platformFeeRate ?? 0.03
          const inputCny = (m as any).inputPriceCny ?? 0
          const outputCny = (m as any).outputPriceCny ?? 0
          const computedInputText = inputCny > 0 ? `¥${(inputCny * (1 + feeRate)).toFixed(2)}/1M tokens` : m.inputPriceText
          const computedOutputText = outputCny > 0 ? `¥${(outputCny * (1 + feeRate)).toFixed(2)}/1M tokens` : m.outputPriceText
          return {
            id: m.modelKey,
            provider: m.provider,
            vendor: m.vendor ?? undefined,
            modelType: (m as any).modelType ?? '',
            name: m.name,
            description: m.description,
            inputPriceCny: inputCny,
            outputPriceCny: outputCny,
            platformFeeRate: feeRate,
            inputPriceText: computedInputText,
            outputPriceText: computedOutputText,
            rating: m.rating,
            ratingCount: m.ratingCount,
            contextWindow: m.contextWindow,
            latencyText: m.latencyText,
            successRateText: m.successRateText,
            maxOutputText: m.maxOutputText,
            capabilityTags: Array.isArray(m.capabilityTags) ? m.capabilityTags : [],
            useCases: Array.isArray(m.useCases) ? m.useCases : [],
            modalities: Array.isArray(m.modalities) ? m.modalities : [],
            trainingCutoff: m.trainingCutoff ?? undefined,
            rpmLimitText: m.rpmLimitText ?? undefined,
            tpmLimitText: m.tpmLimitText ?? undefined,
            concurrencyText: m.concurrencyText ?? undefined,
            featureSupportText: m.featureSupportText ?? undefined,
            communityReview: m.communityReview ?? undefined,
            status: m.status,
          }
        })
      }
    } catch {
      // 表不存在时回退到默认数据
    }

    // 如果数据库为空，使用内置默认数据（真实价格 + 3%手续费）
    if (items.length === 0) {
      const fee = 1.03 // 3%手续费
      items = [
        // ── DeepSeek 系列 ──
        { id: 'deepseek-v4-pro', provider: 'DeepSeek', vendor: 'DeepSeek', modelType: 'deepseek', name: 'DeepSeek V4 Pro', description: '最新旗舰推理模型，1M上下文窗口，384K最大输出，支持深度思考和工具调用。', inputPriceCny: 1.05, outputPriceCny: 25.3, platformFeeRate: 0.03, inputPriceText: `¥${(1.05*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(25.3*fee).toFixed(2)}/1M tokens`, rating: 4.9, ratingCount: 210000, contextWindow: '1M', latencyText: '450ms', successRateText: '99.3%', maxOutputText: '384K', capabilityTags: ['推理', '工具调用', '深度思考', '超长上下文'], modalities: ['文本'], trainingCutoff: '2025年5月', rpmLimitText: '动态调整', tpmLimitText: '动态调整', concurrencyText: '动态', featureSupportText: '✓ 函数调用 / ✓ JSON模式 / ✓ 思考模式', status: 'connected', communityReview: { author: 'ai_researcher', content: 'V4 Pro 推理能力极强，数学和代码任务表现超越 o3，价格还很便宜。', ageLabel: '1天前' } },
        { id: 'deepseek-v4-flash', provider: 'DeepSeek', vendor: 'DeepSeek', modelType: 'deepseek', name: 'DeepSeek V4 Flash', description: '高性价比旗舰，1M上下文，极低输入成本，适合大规模调用和日常任务。', inputPriceCny: 0.20, outputPriceCny: 2.0, platformFeeRate: 0.03, inputPriceText: `¥${(0.20*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(2.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 185000, contextWindow: '1M', latencyText: '220ms', successRateText: '99.5%', maxOutputText: '384K', capabilityTags: ['超低价', '超长上下文', '工具调用'], modalities: ['文本'], trainingCutoff: '2025年5月', rpmLimitText: '动态调整', tpmLimitText: '动态调整', concurrencyText: '动态', featureSupportText: '✓ 函数调用 / ✓ JSON模式', status: 'connected', communityReview: { author: 'startup_cto', content: '日常任务首选，性价比无敌，输入成本几乎可以忽略不计。', ageLabel: '3天前' } },
        { id: 'deepseek-chat', provider: 'DeepSeek', vendor: 'DeepSeek', modelType: 'deepseek', name: 'DeepSeek V3 (Chat)', description: '通用对话模型，128K上下文，中文理解极强，性价比出色。', inputPriceCny: 1.0, outputPriceCny: 2.0, platformFeeRate: 0.03, inputPriceText: `¥${(1.0*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(2.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 156000, contextWindow: '128K', latencyText: '280ms', successRateText: '99.2%', maxOutputText: '8K', capabilityTags: ['中文优化', '超低价', '函数调用'], modalities: ['文本'], trainingCutoff: '2025年3月', rpmLimitText: '动态调整', tpmLimitText: '动态调整', concurrencyText: '动态', featureSupportText: '✓ 函数调用 / ✓ JSON模式 / ✓ FIM补全', status: 'connected' },
        { id: 'deepseek-reasoner', provider: 'DeepSeek', vendor: 'DeepSeek', modelType: 'deepseek', name: 'DeepSeek R1', description: '开源推理模型，数学竞赛级别能力，支持思维链输出。', inputPriceCny: 3.0, outputPriceCny: 6.0, platformFeeRate: 0.03, inputPriceText: `¥${(3.0*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(6.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 142000, contextWindow: '128K', latencyText: '540ms', successRateText: '98.8%', maxOutputText: '8K', capabilityTags: ['推理', '数学', '思维链'], modalities: ['文本'], trainingCutoff: '2025年1月', rpmLimitText: '动态调整', tpmLimitText: '动态调整', concurrencyText: '动态', featureSupportText: '✓ 思维链输出', status: 'connected' },
        // ── Kimi/Moonshot 系列 ──
        { id: 'kimi-k2.6', provider: 'Kimi', vendor: 'Moonshot AI', modelType: 'kimi', name: 'Kimi K2.6', description: '最新旗舰多模态模型，支持文本/图片/视频理解，256K上下文。', inputPriceCny: 6.9, outputPriceCny: 29.0, platformFeeRate: 0.03, inputPriceText: `¥${(6.9*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(29.0*fee).toFixed(2)}/1M tokens`, rating: 4.9, ratingCount: 98000, contextWindow: '256K', latencyText: '380ms', successRateText: '99.1%', maxOutputText: '16K', capabilityTags: ['多模态', '视觉', '视频理解', '长上下文'], modalities: ['文本', '图像', '视频'], trainingCutoff: '2025年4月', rpmLimitText: '100 req/min', tpmLimitText: '1M tokens/min', concurrencyText: '50', featureSupportText: '✓ 图片理解 / ✓ 视频理解 / ✓ 函数调用', status: 'connected', communityReview: { author: 'multimodal_dev', content: '视频理解能力很强，图文混合任务效果出色。', ageLabel: '2天前' } },
        { id: 'kimi-k2.5', provider: 'Kimi', vendor: 'Moonshot AI', modelType: 'kimi', name: 'Kimi K2.5', description: '多模态模型，支持思考模式和联网搜索，128K上下文。', inputPriceCny: 4.4, outputPriceCny: 14.5, platformFeeRate: 0.03, inputPriceText: `¥${(4.4*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(14.5*fee).toFixed(2)}/1M tokens`, rating: 4.7, ratingCount: 86000, contextWindow: '128K', latencyText: '320ms', successRateText: '99.0%', maxOutputText: '16K', capabilityTags: ['多模态', '联网搜索', '思考模式'], modalities: ['文本', '图像'], trainingCutoff: '2025年2月', rpmLimitText: '100 req/min', tpmLimitText: '1M tokens/min', concurrencyText: '50', featureSupportText: '✓ 图片理解 / ✓ 联网搜索 / ✓ 思考模式', status: 'connected' },
        { id: 'kimi-k2-0905-preview', provider: 'Kimi', vendor: 'Moonshot AI', modelType: 'kimi', name: 'Kimi K2', description: 'Agent编码增强模型，128K上下文，适合工具调用和代码生成。', inputPriceCny: 2.1, outputPriceCny: 9.0, platformFeeRate: 0.03, inputPriceText: `¥${(2.1*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(9.0*fee).toFixed(2)}/1M tokens`, rating: 4.7, ratingCount: 72000, contextWindow: '128K', latencyText: '350ms', successRateText: '98.9%', maxOutputText: '16K', capabilityTags: ['Agent', '代码', '工具调用'], modalities: ['文本'], trainingCutoff: '2025年1月', rpmLimitText: '100 req/min', tpmLimitText: '1M tokens/min', concurrencyText: '50', featureSupportText: '✓ 函数调用 / ✓ Agent模式', status: 'connected' },
        { id: 'kimi-k2-thinking', provider: 'Kimi', vendor: 'Moonshot AI', modelType: 'kimi', name: 'Kimi K2 Thinking', description: '深度推理模型，支持思维链输出。', inputPriceCny: 4.2, outputPriceCny: 18.0, platformFeeRate: 0.03, inputPriceText: `¥${(4.2*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(18.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 65000, contextWindow: '128K', latencyText: '580ms', successRateText: '98.7%', maxOutputText: '16K', capabilityTags: ['推理', '思维链', '数学'], modalities: ['文本'], trainingCutoff: '2025年1月', rpmLimitText: '60 req/min', tpmLimitText: '500K tokens/min', concurrencyText: '30', featureSupportText: '✓ 思维链输出 / ✓ 深度推理', status: 'connected' },
        // ── OpenAI 系列 ──
        { id: 'gpt-4.1', provider: 'OpenAI', vendor: 'OpenAI', modelType: 'openai', name: 'GPT-4.1', description: '最新旗舰模型，128K上下文，适合高质量生成与复杂对话。', inputPriceCny: 14.5, outputPriceCny: 58.0, platformFeeRate: 0.03, inputPriceText: `¥${(14.5*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(58.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 180000, contextWindow: '128K', latencyText: '350ms', successRateText: '99.5%', maxOutputText: '32K', capabilityTags: ['通用', '代码', '函数调用'], modalities: ['文本'], trainingCutoff: '2025年2月', rpmLimitText: '500 req/min', tpmLimitText: '800K tokens/min', concurrencyText: '50', featureSupportText: '✓ 函数调用 / ✓ JSON模式 / ✓ 视觉', status: 'connected' },
        { id: 'gpt-4o-mini', provider: 'OpenAI', vendor: 'OpenAI', modelType: 'openai', name: 'GPT-4o Mini', description: '轻量高效，适合高频低成本场景。', inputPriceCny: 1.09, outputPriceCny: 4.35, platformFeeRate: 0.03, inputPriceText: `¥${(1.09*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(4.35*fee).toFixed(2)}/1M tokens`, rating: 4.5, ratingCount: 128000, contextWindow: '128K', latencyText: '190ms', successRateText: '98.9%', maxOutputText: '16K', capabilityTags: ['轻量', '低成本'], modalities: ['文本', '图像'], trainingCutoff: '2024年10月', rpmLimitText: '500 req/min', tpmLimitText: '2M tokens/min', concurrencyText: '100', featureSupportText: '✓ 函数调用 / ✓ 视觉', status: 'connected' },
        // ── Anthropic 系列 ──
        { id: 'claude-sonnet-4-6', provider: 'Anthropic', vendor: 'Anthropic', modelType: 'anthropic', name: 'Claude Sonnet 4.6', description: '适合长文本理解、写作和复杂问答，代码能力顶尖。', inputPriceCny: 21.8, outputPriceCny: 109.0, platformFeeRate: 0.03, inputPriceText: `¥${(21.8*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(109.0*fee).toFixed(2)}/1M tokens`, rating: 4.9, ratingCount: 200000, contextWindow: '200K', latencyText: '430ms', successRateText: '99.3%', maxOutputText: '64K', capabilityTags: ['代码', '长文', '推理'], modalities: ['文本', '图像'], trainingCutoff: '2025年3月', rpmLimitText: '60 req/min', tpmLimitText: '400K tokens/min', concurrencyText: '30', featureSupportText: '✓ 函数调用 / ✓ 思维链 / ✓ 视觉', status: 'connected' },
        { id: 'claude-3-5-sonnet-latest', provider: 'Anthropic', vendor: 'Anthropic', modelType: 'anthropic', name: 'Claude 3.5 Sonnet', description: '适合长文本理解、写作和复杂问答。', inputPriceCny: 21.8, outputPriceCny: 109.0, platformFeeRate: 0.03, inputPriceText: `¥${(21.8*fee).toFixed(2)}/1M tokens`, outputPriceText: `¥${(109.0*fee).toFixed(2)}/1M tokens`, rating: 4.8, ratingCount: 175000, contextWindow: '200K', latencyText: '450ms', successRateText: '99.2%', maxOutputText: '8K', capabilityTags: ['代码', '长文', '写作'], modalities: ['文本', '图像'], trainingCutoff: '2025年1月', rpmLimitText: '60 req/min', tpmLimitText: '400K tokens/min', concurrencyText: '30', featureSupportText: '✓ 函数调用 / ✓ 视觉', status: 'connected' },
      ]
    }

    // 动态构建供应商分组
    const providerCounts = new Map<string, number>()
    for (const item of items) {
      const key = String(item.provider || '').toLowerCase()
      providerCounts.set(key, (providerCounts.get(key) || 0) + 1)
    }
    const providerFilterItems = [{ id: 'all', label: '全部供应商', count: items.length }]
    const providerLabelMap: Record<string, string> = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', deepseek: 'DeepSeek', kimi: 'Kimi (Moonshot)', qwen: '通义千问' }
    for (const [key, count] of providerCounts.entries()) {
      providerFilterItems.push({ id: key, label: providerLabelMap[key] || key, count })
    }

    // 动态构建能力分组
    const capabilityCounts = new Map<string, number>()
    for (const item of items) {
      for (const tag of (Array.isArray(item.capabilityTags) ? item.capabilityTags : [])) {
        capabilityCounts.set(String(tag), (capabilityCounts.get(String(tag)) || 0) + 1)
      }
    }
    const capabilityFilterItems = [{ id: 'all', label: '全部', count: items.length }]
    for (const [tag, count] of capabilityCounts.entries()) {
      capabilityFilterItems.push({ id: tag, label: tag, count })
    }

    // 动态构建模型类型分组
    const modelTypeCounts = new Map<string, number>()
    for (const item of items) {
      const mt = String((item as any).modelType || '').toLowerCase()
      if (mt) modelTypeCounts.set(mt, (modelTypeCounts.get(mt) || 0) + 1)
    }
    const modelTypeLabelMap: Record<string, string> = { deepseek: 'DeepSeek', kimi: 'Kimi', openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', qwen: '通义千问', zhipu: '智谱', baichuan: '百川' }
    const modelTypeFilterItems = [{ id: 'all', label: '全部类型', count: items.length }]
    for (const [key, count] of modelTypeCounts.entries()) {
      modelTypeFilterItems.push({ id: key, label: modelTypeLabelMap[key] || key, count })
    }

    return {
      total: items.length,
      providerGroups: [{ label: '供应商', items: providerFilterItems }],
      modelTypeGroups: [{ label: '模型类型', items: modelTypeFilterItems }],
      capabilityGroups: [{ label: '能力', items: capabilityFilterItems }],
      billingGroups: [
        { label: '计费类型', items: [{ id: 'metered', label: '按量计费', count: items.length }, { id: 'subscription', label: '包月订阅', count: 0 }] },
      ],
      endpoint: 'https://api.kapibala.ai/v1',
      platformFeeRate: 0.03,
      platformFeeNote: '平台收取3%手续费，以上价格均已包含手续费',
      items,
    }
  }

  // ── API Key 管理 ──────────────────────────────────────────────────────────
  app.get('/wallet/apikeys', { preHandler: app.authenticate }, async (req) => {
    const keys = await app.prisma.apiKey.findMany({ where: { userId: req.user!.sub }, orderBy: { createdAt: 'desc' } })
    return keys.map(serializeApiKey)
  })

  app.get('/wallet/api-config/quota', { preHandler: app.authenticate }, async (req) => {
    const [config, usage] = await Promise.all([getOrCreateApiConfig(req.user!.sub), getQuotaUsage(req.user!.sub)])
    return {
      enabled: config.quotaEnabled,
      dailyLimitTokens: Number(config.dailyLimitTokens),
      monthlyLimitTokens: Number(config.monthlyLimitTokens),
      dailyUsedTokens: usage.dailyUsedTokens,
      monthlyUsedTokens: usage.monthlyUsedTokens,
      alertThresholds: config.alertThresholds,
      notifyInApp: config.notifyInApp,
      notifyEmail: config.notifyEmail,
      notifyWebhook: config.notifyWebhook,
      webhookUrl: config.webhookUrl,
      updatedAt: config.updatedAt,
    }
  })

  app.put('/wallet/api-config/quota', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      enabled: z.boolean().optional(),
      dailyLimitTokens: z.number().int().min(0).optional(),
      monthlyLimitTokens: z.number().int().min(0).optional(),
      alertThresholds: z.array(z.number().int().min(1).max(100)).max(5).optional(),
      notifyInApp: z.boolean().optional(),
      notifyEmail: z.boolean().optional(),
      notifyWebhook: z.boolean().optional(),
      webhookUrl: z.string().max(300).nullable().optional(),
    }).parse(req.body)
    const updated = await app.prisma.apiConfig.upsert({
      where: { userId: req.user!.sub },
      create: {
        userId: req.user!.sub,
        quotaEnabled: body.enabled ?? true,
        dailyLimitTokens: BigInt(body.dailyLimitTokens ?? 50000),
        monthlyLimitTokens: BigInt(body.monthlyLimitTokens ?? 500000),
        alertThresholds: body.alertThresholds ?? [80, 90],
        notifyInApp: body.notifyInApp ?? true,
        notifyEmail: body.notifyEmail ?? false,
        notifyWebhook: body.notifyWebhook ?? false,
        webhookUrl: body.webhookUrl ?? null,
        routeConfigs: defaultRouteConfigs() as any,
      },
      update: {
        quotaEnabled: body.enabled,
        dailyLimitTokens: body.dailyLimitTokens == null ? undefined : BigInt(body.dailyLimitTokens),
        monthlyLimitTokens: body.monthlyLimitTokens == null ? undefined : BigInt(body.monthlyLimitTokens),
        alertThresholds: body.alertThresholds,
        notifyInApp: body.notifyInApp,
        notifyEmail: body.notifyEmail,
        notifyWebhook: body.notifyWebhook,
        webhookUrl: body.webhookUrl === undefined ? undefined : body.webhookUrl,
      },
    })
    const usage = await getQuotaUsage(req.user!.sub)
    return {
      enabled: updated.quotaEnabled,
      dailyLimitTokens: Number(updated.dailyLimitTokens),
      monthlyLimitTokens: Number(updated.monthlyLimitTokens),
      dailyUsedTokens: usage.dailyUsedTokens,
      monthlyUsedTokens: usage.monthlyUsedTokens,
      alertThresholds: updated.alertThresholds,
      notifyInApp: updated.notifyInApp,
      notifyEmail: updated.notifyEmail,
      notifyWebhook: updated.notifyWebhook,
      webhookUrl: updated.webhookUrl,
      updatedAt: updated.updatedAt,
    }
  })

  app.get('/wallet/api-config/routes', { preHandler: app.authenticate }, async (req) => {
    const config = await getOrCreateApiConfig(req.user!.sub)
    return Array.isArray(config.routeConfigs) && config.routeConfigs.length ? config.routeConfigs : defaultRouteConfigs()
  })

  app.put('/wallet/api-config/routes', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({ items: z.array(RouteConfigItemSchema).min(1).max(20) }).parse(req.body)
    const updated = await app.prisma.apiConfig.upsert({
      where: { userId: req.user!.sub },
      create: {
        userId: req.user!.sub,
        quotaEnabled: true,
        dailyLimitTokens: 50000,
        monthlyLimitTokens: 500000,
        alertThresholds: [80, 90],
        notifyInApp: true,
        notifyEmail: false,
        notifyWebhook: false,
        routeConfigs: body.items as any,
      },
      update: { routeConfigs: body.items as any },
    })
    return { items: (updated.routeConfigs as any[]) || body.items }
  })

  app.get('/wallet/api-center', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({ days: z.coerce.number().default(7) }).parse(req.query)
    const [usage, config, quotaUsage] = await Promise.all([
      buildAiUsageOverview(req.user!.sub, q.days),
      getOrCreateApiConfig(req.user!.sub),
      getQuotaUsage(req.user!.sub),
    ])
    const routes = Array.isArray(config.routeConfigs) && config.routeConfigs.length ? config.routeConfigs : defaultRouteConfigs()
    return {
      usage,
      quota: {
        enabled: config.quotaEnabled,
        dailyLimitTokens: Number(config.dailyLimitTokens),
        monthlyLimitTokens: Number(config.monthlyLimitTokens),
        dailyUsedTokens: quotaUsage.dailyUsedTokens,
        monthlyUsedTokens: quotaUsage.monthlyUsedTokens,
        alertThresholds: config.alertThresholds,
        notifyInApp: config.notifyInApp,
        notifyEmail: config.notifyEmail,
        notifyWebhook: config.notifyWebhook,
        webhookUrl: config.webhookUrl,
        updatedAt: config.updatedAt,
      },
      routes,
      market: await buildApiMarket(),
    }
  })

  app.post('/wallet/apikeys', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(1).max(50),
      provider: z.string().default('kapibala'),
      groupName: z.string().max(50).optional(),
      quotaTokens: z.number().int().min(0).default(1_000_000),
      rateLimitPerMin: z.number().int().min(0).max(100000).optional(),
      expiresAt: z.string().datetime().nullable().optional(),
      unlimitedQuota: z.boolean().optional(),
      batchCount: z.number().int().min(1).max(20).default(1),
    }).parse(req.body)

    const existing = await app.prisma.apiKey.count({ where: { userId: req.user!.sub } })
    if (existing + body.batchCount > 20) throw app.httpErrors.badRequest('最多保留 20 个 API Key')

    const raws: string[] = []
    const created = await app.prisma.$transaction(async (tx) => {
      const result = [] as any[]
      for (let index = 0; index < body.batchCount; index += 1) {
        const { raw, prefix } = generateApiKey()
        raws.push(raw)
        const key = await tx.apiKey.create({
          data: {
            userId: req.user!.sub,
            name: body.batchCount > 1 ? `${body.name}-${index + 1}` : body.name,
            prefix,
            keyHash: hashKey(raw),
            provider: body.provider,
            groupName: body.groupName,
            quotaTokens: BigInt(body.quotaTokens),
            unlimitedQuota: body.unlimitedQuota ?? false,
            rateLimitPerMin: body.rateLimitPerMin,
            balanceUsd: body.provider === 'openai' ? 45.2 : body.provider === 'anthropic' ? 8.4 : 0,
            expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
          }
        })
        result.push(key)
      }
      return result
    })
    return {
      id: created[0].id,
      name: created[0].name,
      prefix: created[0].prefix,
      key: raws[0],
      createdAt: created[0].createdAt,
      items: created.map(serializeApiKey),
    }
  })

  app.patch('/wallet/apikeys/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      name: z.string().max(50).optional(),
      enabled: z.boolean().optional(),
      rateLimitPerMin: z.number().int().min(0).max(100000).optional(),
      balanceUsd: z.number().min(0).max(100000).optional(),
      groupName: z.string().max(50).nullable().optional(),
      quotaTokens: z.number().int().min(0).optional(),
      unlimitedQuota: z.boolean().optional(),
    }).parse(req.body)

    const key = await app.prisma.apiKey.findFirst({ where: { id, userId: req.user!.sub } })
    if (!key) throw app.httpErrors.notFound()

    const updated = await app.prisma.apiKey.update({
      where: { id },
      data: {
        name: body.name,
        enabled: body.enabled,
        rateLimitPerMin: body.rateLimitPerMin,
        balanceUsd: body.balanceUsd,
        groupName: body.groupName === undefined ? undefined : body.groupName,
        quotaTokens: body.quotaTokens == null ? undefined : BigInt(body.quotaTokens),
        unlimitedQuota: body.unlimitedQuota,
        lastErrorMessage: body.enabled === false ? null : key.lastErrorMessage,
      }
    })
    return { id: updated.id, name: updated.name, enabled: updated.enabled }
  })

  app.delete('/wallet/apikeys/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = await app.prisma.apiKey.findFirst({ where: { id, userId: req.user!.sub } })
    if (!key) throw app.httpErrors.notFound()
    await app.prisma.apiKey.delete({ where: { id } })
    return { ok: true }
  })

  // ── AI 用量统计 ──────────────────────────────────────────────────────────
  app.get('/wallet/ai-usage', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({ days: z.coerce.number().default(30) }).parse(req.query)
    return buildAiUsageOverview(req.user!.sub, q.days)
  })

  // ── 服务订单查询 ──────────────────────────────────────────────────────────
  app.get('/wallet/orders', { preHandler: app.authenticate }, async (req) => {
    const q = z.object({
      role: z.enum(['buyer', 'seller']).default('buyer'),
      page: z.coerce.number().default(1),
      pageSize: z.coerce.number().max(50).default(10),
    }).parse(req.query)

    const where: Prisma.ServiceOrderWhereInput =
      q.role === 'buyer' ? { buyerId: req.user!.sub } : { sellerId: req.user!.sub }

    const [total, orders] = await Promise.all([
      app.prisma.serviceOrder.count({ where }),
      app.prisma.serviceOrder.findMany({
        where,
        include: { service: { select: { title: true, cover: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      })
    ])

    return {
      total,
      page: q.page,
      items: orders.map((o) => ({
        id: o.id,
        serviceTitle: o.service.title,
        serviceCover: o.service.cover,
        amount: Number(o.amount),
        status: o.status.toLowerCase(),
        requirement: o.requirement,
        rating: o.rating,
        review: o.review,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      }))
    }
  })

  // ── 付费专栏：我的订阅 + 收入冻结列表 ───────────────────────────────────
  app.get('/wallet/column-subscriptions', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const [subscriptions, payouts] = await Promise.all([
      (app.prisma as any).columnSubscription.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { column: { select: { id: true, title: true, cover: true, pricing: true, price: true, authorId: true } } },
      }),
      (app.prisma as any).columnSubscriptionPayout.findMany({
        where: { sellerId: userId },
        orderBy: { freezeUntil: 'desc' },
        take: 100,
        include: { column: { select: { id: true, title: true } } },
      }),
    ])
    return {
      subscriptions: (subscriptions as any[]).map((s) => ({
        id: s.id,
        columnId: s.columnId,
        columnTitle: s.column?.title,
        columnCover: s.column?.cover,
        pricing: s.column?.pricing,
        price: s.column?.price ? Number(s.column.price) : 0,
        expiresAt: s.expiresAt,
        lastPaidAt: s.lastPaidAt,
        isActive: !s.expiresAt || new Date(s.expiresAt) > new Date(),
        createdAt: s.createdAt,
      })),
      payouts: (payouts as any[]).map((p) => ({
        id: p.id,
        columnId: p.columnId,
        columnTitle: p.column?.title,
        amount: Number(p.amount),
        months: p.months,
        status: p.status,
        freezeUntil: p.freezeUntil,
        releasedAt: p.releasedAt,
        createdAt: p.createdAt,
      })),
    }
  })

  // ── 我购买的资源（个人中心：我的购买） ──────────────────────────────────
  app.get('/wallet/resource-purchases', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const q = z.object({
      page: z.coerce.number().min(1).default(1),
      pageSize: z.coerce.number().min(1).max(100).default(20),
      type: z.string().optional(),
    }).parse(req.query)

    const where: any = { userId }
    if (q.type) where.resourceType = q.type

    const [total, purchases] = await Promise.all([
      app.prisma.resourcePurchase.count({ where }),
      app.prisma.resourcePurchase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])

    // 批量取标题/封面，避免 N+1
    const byType: Record<string, string[]> = {}
    purchases.forEach((p) => {
      if (!byType[p.resourceType]) byType[p.resourceType] = []
      byType[p.resourceType].push(p.resourceId)
    })
    const titleMap = new Map<string, { title: string; cover?: string | null }>()
    for (const [type, ids] of Object.entries(byType)) {
      try {
        if (type === 'model') {
          const rows = await app.prisma.model.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.displayName }))
        } else if (type === 'dataset') {
          const rows = await app.prisma.dataset.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.name }))
        } else if (type === 'skill') {
          const rows = await app.prisma.skill.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.name }))
        } else if (type === 'mcp') {
          const rows = await app.prisma.mcpServer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.name }))
        } else if (type === 'tool') {
          const rows = await app.prisma.tool.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, icon: true, cover: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.name, cover: r.cover || r.icon }))
        } else if (type === 'post') {
          const rows = await app.prisma.post.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, cover: true } })
          rows.forEach((r) => titleMap.set(`${type}:${r.id}`, { title: r.title, cover: r.cover }))
        }
      } catch { /* 表不存在则忽略 */ }
    }

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: purchases.map((p) => {
        const meta = titleMap.get(`${p.resourceType}:${p.resourceId}`)
        return {
          id: p.id,
          resourceType: p.resourceType,
          resourceId: p.resourceId,
          title: meta?.title || '已删除资源',
          cover: meta?.cover || null,
          amount: Number(p.amount),
          createdAt: p.createdAt,
          // 与前端路由对齐：mcp 路径为 /plaza/mcp/:id；其余 /plaza/<type>s/:id
          refUrl:
            p.resourceType === 'mcp' ? `/plaza/mcp/${p.resourceId}`
              : p.resourceType === 'post' ? `/feed/post/${p.resourceId}`
              : `/plaza/${p.resourceType}s/${p.resourceId}`,
        }
      }),
    }
  })

  // ── 管理员：手动触发到期专栏付款释放（兜底，正常由 /wallet/balance 懒触发） ─
  app.post('/admin/column-payouts/release', { preHandler: app.authenticate }, async (req) => {
    if (!ensureAdmin(req.user as any)) throw app.httpErrors.forbidden('需要管理员权限')
    const body = z.object({
      sellerId: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    }).parse(req.body || {})
    const { releaseDueColumnPayouts } = await import('../services/column-subscription-settlement.js')
    const result = await releaseDueColumnPayouts(app.prisma, body)
    return { ok: true, ...result }
  })
}
