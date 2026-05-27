import type { Prisma, PrismaClient } from '@prisma/client'

type DbClient = PrismaClient | Prisma.TransactionClient

export const PURCHASABLE_RESOURCE_TYPES = ['model', 'dataset', 'skill', 'mcp', 'tool', 'post'] as const
export type PurchasableResourceType = typeof PURCHASABLE_RESOURCE_TYPES[number]

export function isPurchasableType(t: string): t is PurchasableResourceType {
  return (PURCHASABLE_RESOURCE_TYPES as readonly string[]).includes(t)
}

export type ResourceForPurchase = {
  id: string
  type: PurchasableResourceType
  title: string
  authorId: string
  pricing: string
  price: number
}

/** 拉取购买所需的最小资源信息（返回全字段避免新字段类型未生成的问题） */
export async function loadResourceForPurchase(
  prisma: DbClient,
  type: PurchasableResourceType,
  id: string,
): Promise<ResourceForPurchase | null> {
  switch (type) {
    case 'model': {
      const r: any = await prisma.model.findUnique({ where: { id } })
      return r ? { id: r.id, type, title: r.displayName, authorId: r.authorId, pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) } : null
    }
    case 'dataset': {
      const r: any = await prisma.dataset.findUnique({ where: { id } })
      return r ? { id: r.id, type, title: r.name, authorId: r.authorId, pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) } : null
    }
    case 'skill': {
      const r: any = await prisma.skill.findUnique({ where: { id } })
      return r ? { id: r.id, type, title: r.name, authorId: r.authorId, pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) } : null
    }
    case 'mcp': {
      const r: any = await prisma.mcpServer.findFirst({ where: { OR: [{ id }, { slug: id }] } })
      return r ? { id: r.id, type, title: r.name, authorId: r.authorId, pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) } : null
    }
    case 'tool': {
      const r: any = await prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] } })
      return r ? { id: r.id, type, title: r.name, authorId: r.authorId ?? '', pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) } : null
    }
    case 'post': {
      const r: any = await prisma.post.findUnique({ where: { id } })
      if (!r || r.deletedAt) return null
      return { id: r.id, type, title: r.title, authorId: r.authorId, pricing: r.pricing ?? 'free', price: Number(r.price ?? 0) }
    }
  }
}

/** 单条查询：是否已购买 */
export async function isResourcePurchased(
  prisma: DbClient,
  userId: string,
  type: PurchasableResourceType,
  resourceId: string,
): Promise<boolean> {
  const row = await prisma.resourcePurchase.findUnique({
    where: { userId_resourceId_resourceType: { userId, resourceId, resourceType: type } },
    select: { id: true },
  }).catch(() => null)
  return !!row
}

/** 批量查询：返回 Set<resourceId>，用于列表 DTO 注入 isPurchased */
export async function loadUserPurchaseSet(
  prisma: DbClient,
  userId: string | null | undefined,
  type: PurchasableResourceType,
  resourceIds: string[],
): Promise<Set<string>> {
  if (!userId || !resourceIds.length) return new Set()
  const rows = await prisma.resourcePurchase.findMany({
    where: { userId, resourceType: type, resourceId: { in: resourceIds } },
    select: { resourceId: true },
  }).catch(() => [] as Array<{ resourceId: string }>)
  return new Set(rows.map((r) => r.resourceId))
}

/**
 * 判断查看者对资源的访问状态
 *   - 作者本人/管理员：full access
 *   - 免费资源：full access
 *   - 付费 + 已购：full access
 *   - 付费 + 未购：locked
 */
export type ResourceAccess = {
  hasAccess: boolean
  isPaid: boolean
  isPurchased: boolean
  reason: 'owner' | 'admin' | 'free' | 'purchased' | 'unpurchased' | 'anonymous'
}

export async function checkResourceAccess(prisma: DbClient, input: {
  resource: Pick<ResourceForPurchase, 'authorId' | 'pricing' | 'price' | 'id' | 'type'>
  viewerId?: string | null
  viewerRole?: string | null
}): Promise<ResourceAccess> {
  const { resource, viewerId, viewerRole } = input
  const isPaid = resource.pricing !== 'free' && Number(resource.price) > 0
  if (viewerId && viewerId === resource.authorId) {
    return { hasAccess: true, isPaid, isPurchased: false, reason: 'owner' }
  }
  if (viewerRole && ['ADMIN', 'MODERATOR'].includes(String(viewerRole).toUpperCase())) {
    return { hasAccess: true, isPaid, isPurchased: false, reason: 'admin' }
  }
  if (!isPaid) {
    return { hasAccess: true, isPaid: false, isPurchased: false, reason: 'free' }
  }
  if (!viewerId) {
    return { hasAccess: false, isPaid: true, isPurchased: false, reason: 'anonymous' }
  }
  const purchased = await isResourcePurchased(prisma, viewerId, resource.type, resource.id)
  return purchased
    ? { hasAccess: true, isPaid: true, isPurchased: true, reason: 'purchased' }
    : { hasAccess: false, isPaid: true, isPurchased: false, reason: 'unpurchased' }
}

/**
 * 购买资源：即时结算（与 reward 投币一致）
 *  1) 资源必须 pricing != 'free' AND price > 0
 *  2) 不能购买自己
 *  3) 已购则直接返回（幂等）
 *  4) 事务：买家 cash -= price；作者 cash += price；
 *     写买家 BUY + 卖家 SELL Transaction（SUCCESS）；
 *     创建 ResourcePurchase
 */
export async function purchaseResource(prisma: DbClient, input: {
  resource: ResourceForPurchase
  buyerId: string
}): Promise<{
  purchaseId: string
  amount: number
  isNewPurchase: boolean
  buyerTxId: string | null
  sellerTxId: string | null
}> {
  const { resource, buyerId } = input
  if (resource.pricing === 'free' || resource.price <= 0) {
    throw Object.assign(new Error('该资源为免费资源，无需购买'), { code: 'NOT_PAID' })
  }
  if (resource.authorId && resource.authorId === buyerId) {
    throw Object.assign(new Error('不能购买自己的资源'), { code: 'SELF_PURCHASE' })
  }

  // 幂等：已购买则直接返回现有记录
  const existing = await prisma.resourcePurchase.findUnique({
    where: { userId_resourceId_resourceType: { userId: buyerId, resourceId: resource.id, resourceType: resource.type } },
  }).catch(() => null)
  if (existing) {
    return {
      purchaseId: existing.id,
      amount: Number(existing.amount),
      isNewPurchase: false,
      buyerTxId: (existing as any).transactionId ?? null,
      sellerTxId: null,
    }
  }

  const amount = Math.round(Number(resource.price) * 100) / 100

  // 买家余额校验 + 扣款
  const buyerWallet = await prisma.wallet.upsert({
    where: { userId: buyerId },
    create: { userId: buyerId },
    update: {},
  })
  const available = Number(buyerWallet.cashCny) - Number(buyerWallet.frozenCny)
  if (available < amount) {
    throw Object.assign(new Error('可用余额不足，请先充值'), { code: 'INSUFFICIENT_BALANCE' })
  }
  await prisma.wallet.update({
    where: { userId: buyerId },
    data: { cashCny: { decrement: amount } },
  })

  // 作者直接入账（即时结算，无冻结期）
  if (resource.authorId) {
    await prisma.wallet.upsert({
      where: { userId: resource.authorId },
      create: { userId: resource.authorId, cashCny: amount },
      update: { cashCny: { increment: amount } },
    })
  }

  const buyerTx = await prisma.transaction.create({
    data: {
      userId: buyerId,
      kind: 'BUY' as any,
      amount: -amount,
      status: 'SUCCESS' as any,
      description: `购买${labelOfType(resource.type)}：${resource.title}`,
      metadata: { resourceType: resource.type, resourceId: resource.id, sellerId: resource.authorId } as any,
    },
  })

  let sellerTxId: string | null = null
  if (resource.authorId) {
    const sellerTx = await prisma.transaction.create({
      data: {
        userId: resource.authorId,
        kind: 'SELL' as any,
        amount,
        status: 'SUCCESS' as any,
        description: `${labelOfType(resource.type)}收入：《${resource.title}》`,
        metadata: { resourceType: resource.type, resourceId: resource.id, buyerId } as any,
      },
    })
    sellerTxId = sellerTx.id
  }

  const purchase = await prisma.resourcePurchase.create({
    data: {
      userId: buyerId,
      resourceId: resource.id,
      resourceType: resource.type,
      sellerId: resource.authorId || null,
      amount,
      transactionId: buyerTx.id,
    } as any,
  })

  return {
    purchaseId: purchase.id,
    amount,
    isNewPurchase: true,
    buyerTxId: buyerTx.id,
    sellerTxId,
  }
}

function labelOfType(t: PurchasableResourceType): string {
  return ({ model: '模型', dataset: '数据集', skill: 'Skill', mcp: 'MCP 服务', tool: 'AI 工具', post: '付费帖子' } as const)[t]
}

/**
 * 将资源 DTO 在 viewer 未购买/未授权时去除高敏字段
 * 调用方按字段集合定义自己要清空的字段名（避免误删通用元数据）
 */
export function applyPurchaseGate<T extends Record<string, any>>(
  dto: T,
  access: ResourceAccess,
  hiddenFieldsWhenLocked: ReadonlyArray<keyof T>,
): T & { locked: boolean; lockReason: string | null; isPurchased: boolean; isPaid: boolean } {
  const locked = !access.hasAccess
  const out: any = { ...dto, locked, lockReason: locked ? 'paid_resource' : null, isPurchased: access.isPurchased, isPaid: access.isPaid }
  if (locked) {
    for (const f of hiddenFieldsWhenLocked) {
      out[f] = null
    }
  }
  return out
}
