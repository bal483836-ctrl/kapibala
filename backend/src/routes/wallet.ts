import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

export function registerWalletRoutes(app: FastifyInstance) {
  app.get('/wallet/balance', { preHandler: app.authenticate }, async (req) => {
    let wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    if (!wallet) wallet = await app.prisma.wallet.create({ data: { userId: req.user!.sub } })
    return {
      points: wallet.points,
      cash: Number(wallet.cashCny),
      frozen: Number(wallet.frozenCny),
      currency: 'CNY',
      level: '普通用户'
    }
  })

  app.get('/wallet/transactions', { preHandler: app.authenticate }, async (req) => {
    const list = await app.prisma.transaction.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
      take: 60
    })
    return list.map((t) => ({
      id: t.id, kind: t.kind.toLowerCase(), amount: Number(t.amount), status: t.status.toLowerCase(),
      description: t.description, createdAt: t.createdAt
    }))
  })

  app.post('/wallet/topup', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({ amount: z.number().positive().max(100000), channel: z.enum(['alipay', 'wechat', 'stripe']) }).parse(req.body)
    const tx = await app.prisma.transaction.create({
      data: {
        userId: req.user!.sub, kind: 'TOPUP', amount: body.amount, channel: body.channel,
        description: `充值 ¥${body.amount}`, status: 'PENDING',
        reference: 'kpbl_' + Date.now().toString(36)
      }
    })
    // In production: call Alipay/WeChat/Stripe SDK to create a real pay URL
    return {
      orderId: tx.id,
      payUrl: `https://pay.kapibala.example/${body.channel}/${tx.id}?amount=${body.amount}`
    }
  })

  app.post('/wallet/withdraw', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({ amount: z.number().positive() }).parse(req.body)
    const wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    if (!wallet || Number(wallet.cashCny) < body.amount) throw app.httpErrors.badRequest('余额不足')
    const tx = await app.prisma.$transaction(async (tx) => {
      await tx.wallet.update({ where: { userId: req.user!.sub }, data: {
        cashCny: { decrement: body.amount }, frozenCny: { increment: body.amount }
      }})
      return tx.transaction.create({
        data: { userId: req.user!.sub, kind: 'WITHDRAW', amount: -body.amount, status: 'PENDING',
          description: `提现 ¥${body.amount}` }
      })
    })
    return { orderId: tx.id }
  })
}
