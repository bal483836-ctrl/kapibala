import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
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

    return list.map((transaction: (typeof list)[number]) => ({
      id: transaction.id,
      kind: transaction.kind.toLowerCase(),
      amount: Number(transaction.amount),
      status: transaction.status.toLowerCase(),
      description: transaction.description,
      createdAt: transaction.createdAt
    }))
  })

  app.post('/wallet/topup', { preHandler: app.authenticate }, async (req) => {
    const body = z
      .object({ amount: z.number().positive().max(100000), channel: z.enum(['alipay', 'wechat', 'stripe']) })
      .parse(req.body)

    const transaction = await app.prisma.transaction.create({
      data: {
        userId: req.user!.sub,
        kind: 'TOPUP',
        amount: body.amount,
        channel: body.channel,
        description: `充值 ¥${body.amount}`,
        status: 'PENDING',
        reference: 'kpbl_' + Date.now().toString(36)
      }
    })

    return {
      orderId: transaction.id,
      payUrl: `https://pay.kapibala.example/${body.channel}/${transaction.id}?amount=${body.amount}`
    }
  })

  app.post('/wallet/withdraw', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({ amount: z.number().positive() }).parse(req.body)
    const wallet = await app.prisma.wallet.findUnique({ where: { userId: req.user!.sub } })
    if (!wallet || Number(wallet.cashCny) < body.amount) throw app.httpErrors.badRequest('余额不足')

    const transaction = await app.prisma.$transaction(async (prismaTx: Prisma.TransactionClient) => {
      await prismaTx.wallet.update({
        where: { userId: req.user!.sub },
        data: {
          cashCny: { decrement: body.amount },
          frozenCny: { increment: body.amount }
        }
      })

      return prismaTx.transaction.create({
        data: {
          userId: req.user!.sub,
          kind: 'WITHDRAW',
          amount: -body.amount,
          status: 'PENDING',
          description: `提现 ¥${body.amount}`
        }
      })
    })

    return { orderId: transaction.id }
  })
}
