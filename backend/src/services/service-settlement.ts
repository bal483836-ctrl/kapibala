import type { Prisma, PrismaClient } from '@prisma/client'

type DbClient = PrismaClient | Prisma.TransactionClient

type ServiceOrderSettlementInput = {
  orderId: string
  serviceId: string
  serviceTitle: string
  buyerId: string
  sellerId: string
  amount: Prisma.Decimal | number
  rating?: number | null
  review?: string | null
}

function toNumber(value: Prisma.Decimal | number) {
  return Number(value)
}

export async function createServiceOrderHoldLedger(
  prisma: DbClient,
  input: {
    orderId: string
    serviceId: string
    buyerId: string
    sellerId: string
    amount: Prisma.Decimal | number
  }
) {
  const amount = toNumber(input.amount)
  await prisma.settlementLedger.create({
    data: {
      userId: input.buyerId,
      serviceOrderId: input.orderId,
      kind: 'SERVICE_HOLD',
      amount,
      direction: 'FREEZE',
      balanceDelta: 0,
      description: `服务订单 ${input.orderId.slice(-8)} 冻结资金`,
      metadata: {
        serviceId: input.serviceId,
        sellerId: input.sellerId,
      }
    }
  })
}

export async function settleCompletedServiceOrder(prisma: DbClient, input: ServiceOrderSettlementInput) {
  const amount = Math.round(toNumber(input.amount) * 100) / 100
  const normalizedPlatformFee = Math.round(amount * 0.1 * 100) / 100
  const sellerAmount = Math.round((amount - normalizedPlatformFee) * 100) / 100

  const buyerWallet = await prisma.wallet.upsert({
    where: { userId: input.buyerId },
    create: { userId: input.buyerId },
    update: {}
  })
  const releasableFrozen = Math.min(Math.max(Number(buyerWallet.frozenCny || 0), 0), amount)

  await prisma.serviceOrder.update({
    where: { id: input.orderId },
    data: {
      status: 'COMPLETED',
      rating: input.rating ?? null,
      review: input.review ?? null,
    }
  })

  await prisma.wallet.update({
    where: { userId: input.buyerId },
    data: {
      frozenCny: { decrement: releasableFrozen },
      cashCny: { decrement: amount }
    }
  })

  await prisma.wallet.upsert({
    where: { userId: input.sellerId },
    create: { userId: input.sellerId, cashCny: sellerAmount },
    update: { cashCny: { increment: sellerAmount } }
  })

  await prisma.transaction.updateMany({
    where: {
      userId: input.buyerId,
      kind: 'BUY',
      reference: input.orderId,
      status: 'PENDING'
    },
    data: {
      status: 'SUCCESS',
      description: `购买服务：${input.serviceTitle}`
    }
  })

  const sellerTx = await prisma.transaction.create({
    data: {
      userId: input.sellerId,
      kind: 'SELL',
      amount: sellerAmount,
      status: 'SUCCESS',
      description: `服务收入：${input.serviceTitle}（已扣除 10% 平台费）`,
      reference: input.orderId,
      metadata: {
        grossAmount: amount,
        platformFee: normalizedPlatformFee,
      }
    }
  })

  await prisma.settlementLedger.createMany({
    data: [
      {
        userId: input.buyerId,
        serviceOrderId: input.orderId,
        transactionId: sellerTx.id,
        kind: 'SERVICE_RELEASE',
        amount,
        direction: 'DEBIT',
        balanceDelta: -amount,
        description: `服务订单 ${input.orderId.slice(-8)} 确认完成，扣除冻结资金`,
        metadata: { serviceId: input.serviceId, sellerId: input.sellerId }
      },
      {
        userId: input.sellerId,
        serviceOrderId: input.orderId,
        transactionId: sellerTx.id,
        kind: 'SERVICE_RELEASE',
        amount: sellerAmount,
        direction: 'CREDIT',
        balanceDelta: sellerAmount,
        description: `服务订单 ${input.orderId.slice(-8)} 结算入账`,
        metadata: { serviceId: input.serviceId, buyerId: input.buyerId }
      },
      {
        userId: input.sellerId,
        serviceOrderId: input.orderId,
        transactionId: sellerTx.id,
        kind: 'PLATFORM_FEE',
        amount: normalizedPlatformFee,
        direction: 'DEBIT',
        balanceDelta: -normalizedPlatformFee,
        description: `服务订单 ${input.orderId.slice(-8)} 平台手续费`,
        metadata: { serviceId: input.serviceId, buyerId: input.buyerId }
      }
    ]
  })

  const allRatings = await prisma.serviceOrder.findMany({
    where: { serviceId: input.serviceId, status: 'COMPLETED', rating: { not: null } },
    select: { rating: true }
  })
  const avgRating = allRatings.length
    ? allRatings.reduce((sum, item) => sum + (item.rating ?? 0), 0) / allRatings.length
    : 0

  await prisma.service.update({
    where: { id: input.serviceId },
    data: {
      rating: Math.round(avgRating * 10) / 10,
      reviewsCount: allRatings.length,
      ordersCount: { increment: 1 }
    }
  })

  return {
    platformFee: normalizedPlatformFee,
    sellerAmount,
    sellerTransactionId: sellerTx.id,
  }
}

/**
 * Refund a held service order: unfreeze buyer's funds, mark the BUY transaction
 * as CANCELLED, and append matching settlement ledger entries.
 *
 * Used by both cancel-before-delivery and dispute-resolved-in-buyer-favor paths.
 */
export async function refundHeldServiceOrder(
  prisma: DbClient,
  input: {
    orderId: string
    serviceId: string
    buyerId: string
    sellerId: string
    amount: Prisma.Decimal | number
    reason: string
    finalStatus: 'CANCELLED' | 'REFUNDED'
  }
) {
  const amount = Math.round(toNumber(input.amount) * 100) / 100

  // Unfreeze: clamp by current frozen balance to avoid going negative on legacy rows
  const wallet = await prisma.wallet.upsert({
    where: { userId: input.buyerId },
    create: { userId: input.buyerId },
    update: {}
  })
  const releasable = Math.min(Math.max(Number(wallet.frozenCny || 0), 0), amount)

  await prisma.wallet.update({
    where: { userId: input.buyerId },
    data: { frozenCny: { decrement: releasable } }
  })

  await prisma.serviceOrder.update({
    where: { id: input.orderId },
    data: { status: input.finalStatus }
  })

  await prisma.transaction.updateMany({
    where: {
      userId: input.buyerId,
      kind: 'BUY',
      reference: input.orderId,
      status: 'PENDING'
    },
    data: {
      status: 'CANCELLED',
      description: `订单取消退款：${input.reason}`
    }
  })

  await prisma.settlementLedger.create({
    data: {
      userId: input.buyerId,
      serviceOrderId: input.orderId,
      kind: 'SERVICE_RELEASE',
      amount,
      direction: 'RELEASE',
      balanceDelta: 0,
      description: `服务订单 ${input.orderId.slice(-8)} ${input.finalStatus === 'REFUNDED' ? '已退款' : '已取消'}：${input.reason}`,
      metadata: {
        serviceId: input.serviceId,
        sellerId: input.sellerId,
        finalStatus: input.finalStatus
      }
    }
  })

  return { releasedAmount: releasable }
}
