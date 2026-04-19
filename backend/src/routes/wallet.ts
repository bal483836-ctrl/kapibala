import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import crypto from 'node:crypto'

function hashKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

function generateApiKey(): { raw: string; prefix: string } {
  const raw = 'kpbl_' + crypto.randomBytes(24).toString('base64url')
  return { raw, prefix: raw.slice(0, 10) + '...' }
}

const RewardBodySchema = z.object({
  targetType: z.enum(['post', 'video', 'model', 'dataset', 'skill', 'mcp', 'service']),
  targetId: z.string().min(1),
  points: z.number().int().min(0).max(100000).default(0),
  amount: z.number().min(0).max(100000).default(0),
  message: z.string().max(120).optional(),
}).refine((value) => value.points > 0 || value.amount > 0, {
  message: '至少需要选择一种投币数值'
})

function rewardRefUrl(targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service', targetId: string) {
  switch (targetType) {
    case 'post':
      return `/post/${targetId}`
    case 'video':
      return `/video/${targetId}`
    case 'service':
      return `/plaza/service/${targetId}`
    default:
      return `/plaza/${targetType}/${targetId}`
  }
}

async function resolveRewardTarget(prisma: any, targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service', targetId: string) {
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
  }
}

async function incrementRewardStats(prisma: any, targetType: 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service', targetId: string, points: number, amount: number) {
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
  }
}

export function registerWalletRoutes(app: FastifyInstance) {

  // ── 钱包余额 ──────────────────────────────────────────────────────────────
  app.get('/wallet/balance', { preHandler: app.authenticate }, async (req) => {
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
    // TODO: 接入真实支付网关（支付宝/微信/Stripe）后替换此 URL
    return {
      orderId: transaction.id,
      reference,
      payUrl: `https://pay.kapibala.example/${body.channel}?order=${transaction.id}&amount=${body.amount}`,
      expireAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }
  })

  // ── 支付回调（内部 webhook，生产环境需验签）─────────────────────────────
  app.post('/wallet/topup/callback', async (req) => {
    const body = z.object({
      orderId: z.string(),
      status: z.enum(['success', 'failed']),
      channel: z.string().optional(),
    }).parse(req.body)

    const tx = await app.prisma.transaction.findUnique({ where: { id: body.orderId } })
    if (!tx || tx.status !== 'PENDING') return { ok: false }

    if (body.status === 'success') {
      await app.prisma.$transaction(async (prismaTx) => {
        await prismaTx.transaction.update({
          where: { id: body.orderId },
          data: { status: 'SUCCESS' }
        })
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
        where: { id: body.orderId },
        data: { status: 'FAILED' }
      })
    }
    return { ok: true }
  })

  // ── 统一投币 ───────────────────────────────────────────────────────────────
  app.post('/wallet/reward', { preHandler: app.authenticate }, async (req) => {
    const body = RewardBodySchema.parse(req.body)
    const senderId = req.user!.sub
    const target = await resolveRewardTarget(app.prisma, body.targetType, body.targetId)
    if (!target) throw app.httpErrors.notFound('目标内容不存在')
    if (target.authorId === senderId) throw app.httpErrors.badRequest('不能给自己投币')

    const rewardSummary = await app.prisma.$transaction(async (prismaTx) => {
      const senderWallet = await prismaTx.wallet.upsert({
        where: { userId: senderId },
        create: { userId: senderId },
        update: {},
      })
      const availableCash = Number(senderWallet.cashCny) - Number(senderWallet.frozenCny)
      if (senderWallet.points < body.points) throw app.httpErrors.badRequest('投币余额不足')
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
      bankAccount: z.string().optional(),
      alipayAccount: z.string().optional(),
    }).parse(req.body)

    const wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    const available = wallet ? Number(wallet.cashCny) - Number(wallet.frozenCny) : 0
    if (available < body.amount) throw app.httpErrors.badRequest('可用余额不足')
    if (body.amount < 10) throw app.httpErrors.badRequest('最低提现金额为 ¥10')

    const transaction = await app.prisma.$transaction(async (prismaTx) => {
      await prismaTx.wallet.update({
        where: { userId: req.user!.sub },
        data: { frozenCny: { increment: body.amount } }
      })
      return prismaTx.transaction.create({
        data: {
          userId: req.user!.sub,
          kind: 'WITHDRAW',
          amount: -body.amount,
          status: 'PENDING',
          description: `提现 ¥${body.amount}`,
          metadata: { bankAccount: body.bankAccount, alipayAccount: body.alipayAccount },
        }
      })
    })
    return { orderId: transaction.id, message: '提现申请已提交，预计 1-3 个工作日到账' }
  })

  // ── API Key 管理 ──────────────────────────────────────────────────────────
  app.get('/wallet/apikeys', { preHandler: app.authenticate }, async (req) => {
    const keys = await app.prisma.apiKey.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
    })
    return keys.map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      provider: k.provider,
      quotaTokens: Number(k.quotaTokens),
      usedTokens: Number(k.usedTokens),
      enabled: k.enabled,
      expiresAt: k.expiresAt,
      createdAt: k.createdAt,
    }))
  })

  app.post('/wallet/apikeys', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(1).max(50),
      provider: z.string().default('kapibala'),
      quotaTokens: z.number().default(1_000_000),
    }).parse(req.body)

    const existing = await app.prisma.apiKey.count({ where: { userId: req.user!.sub } })
    if (existing >= 10) throw app.httpErrors.badRequest('最多创建 10 个 API Key')

    const { raw, prefix } = generateApiKey()
    const key = await app.prisma.apiKey.create({
      data: {
        userId: req.user!.sub,
        name: body.name,
        prefix,
        keyHash: hashKey(raw),
        provider: body.provider,
        quotaTokens: body.quotaTokens,
      }
    })
    // 只在创建时返回明文 key，之后不再显示
    return { id: key.id, name: key.name, prefix, key: raw, createdAt: key.createdAt }
  })

  app.patch('/wallet/apikeys/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      name: z.string().optional(),
      enabled: z.boolean().optional(),
    }).parse(req.body)

    const key = await app.prisma.apiKey.findFirst({ where: { id, userId: req.user!.sub } })
    if (!key) throw app.httpErrors.notFound()

    const updated = await app.prisma.apiKey.update({
      where: { id },
      data: { name: body.name, enabled: body.enabled }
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
    const q = z.object({
      days: z.coerce.number().default(30),
    }).parse(req.query)

    const since = new Date(Date.now() - q.days * 86400_000)
    const usage = await app.prisma.aiUsage.findMany({
      where: { userId: req.user!.sub, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    })

    // 按天聚合
    const byDay: Record<string, { inputTokens: number; outputTokens: number; cost: number }> = {}
    for (const u of usage) {
      const day = u.createdAt.toISOString().slice(0, 10)
      if (!byDay[day]) byDay[day] = { inputTokens: 0, outputTokens: 0, cost: 0 }
      byDay[day].inputTokens += u.inputTokens
      byDay[day].outputTokens += u.outputTokens
      byDay[day].cost += Number(u.costCny)
    }

    const totalInputTokens = usage.reduce((s, u) => s + u.inputTokens, 0)
    const totalOutputTokens = usage.reduce((s, u) => s + u.outputTokens, 0)
    const totalTokens = usage.reduce((s, u) => s + (u.totalTokens || 0), 0)
    const totalCost = usage.reduce((s, u) => s + Number(u.costCny), 0)

    const providerStats: Record<string, { totalTokens: number; totalCost: number }> = {}
    const sceneStats: Record<string, { totalTokens: number; totalCost: number }> = {}
    const statusStats: Record<string, number> = {}
    const modelStats: Record<string, { totalTokens: number; totalCost: number }> = {}

    for (const item of usage) {
      const providerKey = item.provider || 'unknown'
      const sceneKey = item.scene || 'default'
      const statusKey = item.status || 'success'
      const modelKey = item.model || 'unknown'
      const itemTotalTokens = item.totalTokens || 0
      const itemCost = Number(item.costCny)

      if (!providerStats[providerKey]) providerStats[providerKey] = { totalTokens: 0, totalCost: 0 }
      if (!sceneStats[sceneKey]) sceneStats[sceneKey] = { totalTokens: 0, totalCost: 0 }
      if (!modelStats[modelKey]) modelStats[modelKey] = { totalTokens: 0, totalCost: 0 }

      providerStats[providerKey].totalTokens += itemTotalTokens
      providerStats[providerKey].totalCost += itemCost
      sceneStats[sceneKey].totalTokens += itemTotalTokens
      sceneStats[sceneKey].totalCost += itemCost
      modelStats[modelKey].totalTokens += itemTotalTokens
      modelStats[modelKey].totalCost += itemCost
      statusStats[statusKey] = (statusStats[statusKey] || 0) + 1
    }

    const apiKeys = await app.prisma.apiKey.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' }
    })

    return {
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalCost: Math.round(totalCost * 10000) / 10000,
      dailyStats: Object.entries(byDay).map(([date, stat]) => ({ date, ...stat })),
      providerStats: Object.entries(providerStats).map(([provider, stat]) => ({
        provider,
        totalTokens: stat.totalTokens,
        totalCost: Math.round(stat.totalCost * 10000) / 10000
      })),
      sceneStats: Object.entries(sceneStats).map(([scene, stat]) => ({
        scene,
        totalTokens: stat.totalTokens,
        totalCost: Math.round(stat.totalCost * 10000) / 10000
      })),
      modelStats: Object.entries(modelStats).map(([model, stat]) => ({
        model,
        totalTokens: stat.totalTokens,
        totalCost: Math.round(stat.totalCost * 10000) / 10000
      })),
      statusStats: Object.entries(statusStats).map(([status, count]) => ({ status, count })),
      apiKeys: apiKeys.map((key) => {
        const quotaTokens = Number(key.quotaTokens)
        const usedTokens = Number(key.usedTokens)
        const remainingTokens = quotaTokens > 0 ? Math.max(quotaTokens - usedTokens, 0) : null
        return {
          id: key.id,
          name: key.name,
          provider: key.provider,
          enabled: key.enabled,
          quotaTokens,
          usedTokens,
          remainingTokens,
          expiresAt: key.expiresAt,
          createdAt: key.createdAt
        }
      })
    }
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
}
