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

    const apiKeys = await app.prisma.apiKey.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
    return {
      totalTokens,
      totalRequests,
      totalCostCny: Math.round(totalCostCny * 10000) / 10000,
      avgLatencyMs: latencyCount ? Math.round(totalLatency / latencyCount) : 0,
      daily: Object.entries(byDay).map(([date, stat]) => ({
        date,
        tokens: stat.tokens,
        requests: stat.requests,
        costCny: Math.round(stat.costCny * 10000) / 10000,
      })),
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

  function buildApiMarket() {
    const items = [
      {
        id: 'gpt-4o', provider: 'OpenAI', vendor: 'OpenAI', name: 'gpt-4o', description: '旗舰多模态模型，支持图像理解与复杂生成。',
        inputPriceText: '$2.50/1M', outputPriceText: '$10.00/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '320ms', successRateText: '99.5%', maxOutputText: '4096', capabilityTags: ['视觉', '函数调用'], modalities: ['图像/文本'], trainingCutoff: '2024年4月', rpmLimitText: '500 req/min', tpmLimitText: '800K tokens', concurrencyText: '50', featureSupportText: '✓ 支持', status: 'connected', communityReview: { author: 'deeplearner_zh', content: '多模态能力很强，处理图文混合任务效果出色，就是价格偏高。', ageLabel: '2天前' }
      },
      {
        id: 'gpt-4o-mini', provider: 'OpenAI', vendor: 'OpenAI', name: 'gpt-4o-mini', description: '轻量高效，适合高频低成本场景。', inputPriceText: '$0.15/1M', outputPriceText: '$0.60/1M', rating: 4.5, ratingCount: 128000, contextWindow: '128K', latencyText: '190ms', successRateText: '98.9%', maxOutputText: '4096', capabilityTags: ['轻量'], status: 'available'
      },
      {
        id: 'o1', provider: 'OpenAI', vendor: 'OpenAI', name: 'o1', description: '思考增强型模型，数学/科学/代码复杂问题首选。', inputPriceText: '$15.00/1M', outputPriceText: '$60.00/1M', rating: 4.9, ratingCount: 200000, contextWindow: '200K', latencyText: '680ms', successRateText: '99.1%', maxOutputText: '8192', capabilityTags: ['推理'], status: 'available'
      },
      {
        id: 'claude-3-5-sonnet', provider: 'Anthropic', vendor: 'Anthropic', name: 'claude-3-5-sonnet', description: '代码能力顶尖，长文档理解与安全性俱佳。', inputPriceText: '$3.00/1M', outputPriceText: '$15.00/1M', rating: 4.9, ratingCount: 200000, contextWindow: '200K', latencyText: '430ms', successRateText: '99.3%', maxOutputText: '8192', capabilityTags: ['代码', '长文'], status: 'available'
      },
      {
        id: 'deepseek-v3', provider: 'DeepSeek', vendor: 'DeepSeek', name: 'DeepSeek-V3', description: '国产旗舰，中文理解极强，性价比出色。', inputPriceText: '$0.27/1M', outputPriceText: '$1.10/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '280ms', successRateText: '99.2%', maxOutputText: '4096', capabilityTags: ['中文优化', '超低价'], status: 'connected'
      },
      {
        id: 'deepseek-r1', provider: 'DeepSeek', vendor: 'DeepSeek', name: 'DeepSeek-R1', description: '开源推理模型，数学竞赛级别能力突出。', inputPriceText: '$0.55/1M', outputPriceText: '$2.19/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '540ms', successRateText: '98.8%', maxOutputText: '8192', capabilityTags: ['推理'], status: 'available'
      },
      {
        id: 'gemini-2-0-flash', provider: 'Google', vendor: 'Google', name: 'gemini-2.0-flash', description: '超快多模态模型，适合轻量交互场景。', inputPriceText: '$0.10/1M', outputPriceText: '$0.40/1M', rating: 4.7, ratingCount: 86000, contextWindow: '1M', latencyText: '180ms', successRateText: '98.7%', maxOutputText: '4096', capabilityTags: ['视觉', '多模态'], status: 'available'
      },
      {
        id: 'qwen2-5-72b', provider: 'Qwen', vendor: '通义千问', name: 'qwen2.5-72b', description: '中文理解与代码生成均衡，企业落地友好，可灵活私有化。', inputPriceText: '$0.60/1M', outputPriceText: '$2.40/1M', rating: 4.8, ratingCount: 92000, contextWindow: '128K', latencyText: '260ms', successRateText: '99.0%', maxOutputText: '8192', capabilityTags: ['中文', '代码'], status: 'available', communityReview: { author: 'enterprise_dev', content: '中文理解和生成质量很高，数学也不错，开源可本地部署，企业首选。', ageLabel: '1周前' }
      }
    ]
    return {
      total: items.length,
      providerGroups: [
        { label: '供应商', items: [{ id: 'all', label: '全部供应商', count: items.length }, { id: 'openai', label: 'OpenAI', count: 3 }, { id: 'anthropic', label: 'Anthropic', count: 1 }, { id: 'google', label: 'Google', count: 1 }, { id: 'deepseek', label: 'DeepSeek', count: 2 }, { id: 'qwen', label: '通义千问', count: 1 }] },
      ],
      capabilityGroups: [
        { label: '能力', items: [{ id: 'all', label: '全部', count: items.length }, { id: '对话', label: '对话', count: 15 }, { id: '代码', label: '代码', count: 8 }, { id: '视觉', label: '视觉', count: 6 }, { id: '推理', label: '推理', count: 4 }] },
      ],
      billingGroups: [
        { label: '计费类型', items: [{ id: 'metered', label: '按量计费', count: 18 }, { id: 'subscription', label: '包月订阅', count: 2 }] },
      ],
      endpoint: 'https://api.kapibala.ai/v1',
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
      market: buildApiMarket(),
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
}
