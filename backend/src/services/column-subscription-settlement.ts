import type { Prisma, PrismaClient } from '@prisma/client'

type DbClient = PrismaClient | Prisma.TransactionClient

/**
 * 付费专栏订阅方案
 * - months: 订阅时长（月）
 * - price:  该方案总价（元，2 位小数）
 * - label / discountTip：UI 展示用
 */
export type ColumnSubscriptionPlan = {
  months: number
  price: number
  label?: string
  discountTip?: string
}

export const COLUMN_PAYOUT_FREEZE_DAYS = 7
export const DEFAULT_MONTH_DAYS = 30

/** 月数 → 毫秒 */
export function monthsToMs(months: number) {
  return months * DEFAULT_MONTH_DAYS * 24 * 60 * 60 * 1000
}

/**
 * 解析作者定义的订阅方案。空/无效时回退为「单一月度方案，price=column.price」
 */
export function resolveSubscriptionPlans(
  raw: unknown,
  fallbackPrice: number,
): ColumnSubscriptionPlan[] {
  const fallback: ColumnSubscriptionPlan[] = fallbackPrice > 0
    ? [{ months: 1, price: Math.round(fallbackPrice * 100) / 100, label: '月度' }]
    : []
  if (!Array.isArray(raw)) return fallback
  const parsed: ColumnSubscriptionPlan[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const months = Number((item as any).months)
    const price = Number((item as any).price)
    if (!Number.isFinite(months) || months < 1 || months > 60) continue
    if (!Number.isFinite(price) || price < 0 || price > 99999) continue
    parsed.push({
      months: Math.floor(months),
      price: Math.round(price * 100) / 100,
      label: typeof (item as any).label === 'string' ? (item as any).label.slice(0, 30) : undefined,
      discountTip: typeof (item as any).discountTip === 'string' ? (item as any).discountTip.slice(0, 60) : undefined,
    })
  }
  return parsed.length ? parsed : fallback
}

/**
 * 选择匹配 body 中 months/planIndex 的方案；找不到时抛错（由调用方转为 400）
 */
export function pickSubscriptionPlan(
  plans: ColumnSubscriptionPlan[],
  body: { months?: number; planIndex?: number },
): ColumnSubscriptionPlan {
  if (!plans.length) {
    throw new Error('该专栏暂未提供付费订阅方案')
  }
  if (typeof body.planIndex === 'number' && plans[body.planIndex]) {
    return plans[body.planIndex]
  }
  if (typeof body.months === 'number') {
    const found = plans.find((p) => p.months === body.months)
    if (found) return found
  }
  throw new Error('请选择有效的订阅方案')
}

/**
 * 收购付费订阅：原子事务
 * 1) 检查买家可用余额（cashCny - frozenCny）≥ plan.price
 * 2) 买家钱包 cashCny 直接扣 plan.price
 * 3) 作者钱包 cashCny + plan.price，同时 frozenCny + plan.price（冻结 7 天）
 * 4) 创建/续期 ColumnSubscription（expiresAt 顺延，已存在则在原 expiresAt 上累加）
 * 5) 创建 ColumnSubscriptionPayout 行（freezeUntil = now + 7 天）
 * 6) 创建 buyer BUY + seller SELL（SUCCESS）Transaction
 * 7) Column.subscribersCount 仅在首次创建时 +1
 */
export async function purchaseColumnSubscription(prisma: DbClient, input: {
  columnId: string
  columnTitle: string
  sellerId: string
  buyerId: string
  plan: ColumnSubscriptionPlan
}): Promise<{
  subscriptionId: string
  payoutId: string
  expiresAt: Date
  buyerTxId: string
  sellerTxId: string
  amount: number
  isNewSubscription: boolean
}> {
  const amount = Math.round(input.plan.price * 100) / 100
  if (amount < 0) throw new Error('订阅金额不合法')

  const buyerWallet = await prisma.wallet.upsert({
    where: { userId: input.buyerId },
    create: { userId: input.buyerId },
    update: {},
  })
  const available = Number(buyerWallet.cashCny) - Number(buyerWallet.frozenCny)
  if (available < amount) {
    throw Object.assign(new Error('可用余额不足，请先充值'), { code: 'INSUFFICIENT_BALANCE' })
  }

  // 买家扣款
  if (amount > 0) {
    await prisma.wallet.update({
      where: { userId: input.buyerId },
      data: { cashCny: { decrement: amount } },
    })
  }

  // 作者入账并冻结
  await prisma.wallet.upsert({
    where: { userId: input.sellerId },
    create: { userId: input.sellerId, cashCny: amount, frozenCny: amount },
    update: { cashCny: { increment: amount }, frozenCny: { increment: amount } },
  })

  const now = new Date()
  const addedMs = monthsToMs(input.plan.months)

  const existing = await (prisma as any).columnSubscription.findUnique({
    where: { columnId_userId: { columnId: input.columnId, userId: input.buyerId } },
  })

  let subscriptionId: string
  let isNewSubscription = false
  let newExpiresAt: Date
  if (existing) {
    const base = existing.expiresAt && existing.expiresAt > now ? new Date(existing.expiresAt) : now
    newExpiresAt = new Date(base.getTime() + addedMs)
    const updated = await (prisma as any).columnSubscription.update({
      where: { id: existing.id },
      data: { expiresAt: newExpiresAt, lastPaidAt: now },
    })
    subscriptionId = updated.id
  } else {
    newExpiresAt = new Date(now.getTime() + addedMs)
    const created = await (prisma as any).columnSubscription.create({
      data: {
        columnId: input.columnId,
        userId: input.buyerId,
        expiresAt: newExpiresAt,
        lastPaidAt: now,
      },
    })
    subscriptionId = created.id
    isNewSubscription = true
    await prisma.column.update({
      where: { id: input.columnId },
      data: { subscribersCount: { increment: 1 } },
    })
  }

  const freezeUntil = new Date(now.getTime() + COLUMN_PAYOUT_FREEZE_DAYS * 24 * 60 * 60 * 1000)

  const buyerTx = await prisma.transaction.create({
    data: {
      userId: input.buyerId,
      kind: 'BUY' as any,
      amount: -amount,
      status: 'SUCCESS' as any,
      description: `订阅专栏《${input.columnTitle}》×${input.plan.months}个月`,
      metadata: {
        targetType: 'column',
        columnId: input.columnId,
        subscriptionId,
        months: input.plan.months,
        sellerId: input.sellerId,
      } as any,
    },
  })

  const sellerTx = await prisma.transaction.create({
    data: {
      userId: input.sellerId,
      kind: 'SELL' as any,
      amount: amount,
      status: 'SUCCESS' as any,
      description: `专栏订阅收入：《${input.columnTitle}》（冻结 ${COLUMN_PAYOUT_FREEZE_DAYS} 天）`,
      metadata: {
        targetType: 'column',
        columnId: input.columnId,
        subscriptionId,
        months: input.plan.months,
        buyerId: input.buyerId,
        freezeUntil: freezeUntil.toISOString(),
      } as any,
    },
  })

  const payout = await (prisma as any).columnSubscriptionPayout.create({
    data: {
      subscriptionId,
      columnId: input.columnId,
      sellerId: input.sellerId,
      buyerId: input.buyerId,
      amount,
      months: input.plan.months,
      freezeUntil,
      status: 'frozen',
      transactionId: buyerTx.id,
    },
  })

  return {
    subscriptionId,
    payoutId: payout.id,
    expiresAt: newExpiresAt,
    buyerTxId: buyerTx.id,
    sellerTxId: sellerTx.id,
    amount,
    isNewSubscription,
  }
}

/**
 * 懒释放：扫描指定用户（或全局）已到期但仍冻结的 payout，
 * 将作者钱包 frozenCny 减回，payout 标记 released。
 *
 * 由 /wallet/me / 订阅查询 / admin 手动触发调用，避免引入新的定时任务。
 * 返回释放的金额合计与笔数。
 */
export async function releaseDueColumnPayouts(prisma: DbClient, opts?: {
  sellerId?: string
  limit?: number
}): Promise<{ releasedCount: number; releasedAmount: number }> {
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 500)
  const due: Array<{ id: string; sellerId: string; amount: any }> = await (prisma as any).columnSubscriptionPayout.findMany({
    where: {
      status: 'frozen',
      freezeUntil: { lte: new Date() },
      ...(opts?.sellerId ? { sellerId: opts.sellerId } : {}),
    },
    orderBy: { freezeUntil: 'asc' },
    take: limit,
    select: { id: true, sellerId: true, amount: true },
  })

  if (!due.length) return { releasedCount: 0, releasedAmount: 0 }

  let released = 0
  for (const p of due) {
    const amt = Number(p.amount)
    // 条件更新：只有仍处于 frozen 的记录才会被改写为 released，
    // 防止并发释放导致钱包重复扣 frozenCny
    const upd = await (prisma as any).columnSubscriptionPayout.updateMany({
      where: { id: p.id, status: 'frozen' },
      data: { status: 'released', releasedAt: new Date() },
    })
    if (upd.count === 0) continue
    const wallet = await prisma.wallet.findUnique({ where: { userId: p.sellerId } })
    const releasable = Math.min(Math.max(Number(wallet?.frozenCny || 0), 0), amt)
    if (releasable > 0) {
      await prisma.wallet.update({
        where: { userId: p.sellerId },
        data: { frozenCny: { decrement: releasable } },
      })
    }
    released += amt
  }

  return { releasedCount: due.length, releasedAmount: released }
}

/**
 * 判断用户对专栏的访问权
 * - 作者本人/管理员：永久可访问
 * - 免费专栏：所有人可访问
 * - 付费专栏：需要存在订阅记录且 expiresAt 未过期（null=永久）
 */
export async function checkColumnAccess(prisma: DbClient, input: {
  columnId: string
  pricing: string
  authorId: string
  viewerId?: string | null
  viewerRole?: string | null
}): Promise<{ hasAccess: boolean; subscription: any | null; reason: 'owner' | 'admin' | 'free' | 'subscribed' | 'unsubscribed' | 'expired' | 'anonymous' }> {
  if (input.viewerId && input.viewerId === input.authorId) {
    return { hasAccess: true, subscription: null, reason: 'owner' }
  }
  if (input.viewerRole && ['ADMIN', 'MODERATOR'].includes(String(input.viewerRole).toUpperCase())) {
    return { hasAccess: true, subscription: null, reason: 'admin' }
  }
  if (input.pricing === 'free') {
    return { hasAccess: true, subscription: null, reason: 'free' }
  }
  if (!input.viewerId) {
    return { hasAccess: false, subscription: null, reason: 'anonymous' }
  }
  const sub = await (prisma as any).columnSubscription.findUnique({
    where: { columnId_userId: { columnId: input.columnId, userId: input.viewerId } },
  })
  if (!sub) return { hasAccess: false, subscription: null, reason: 'unsubscribed' }
  if (sub.expiresAt && new Date(sub.expiresAt) < new Date()) {
    return { hasAccess: false, subscription: sub, reason: 'expired' }
  }
  return { hasAccess: true, subscription: sub, reason: 'subscribed' }
}
