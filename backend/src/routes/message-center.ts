import type { FastifyInstance } from 'fastify'
import { Prisma, type NotificationType, type OrderStatus } from '@prisma/client'
import { z } from 'zod'

const replyTypes: NotificationType[] = ['COMMENT', 'MENTION']
const orderTypes: NotificationType[] = ['ORDER', 'SALE', 'REVIEW']
const notificationTypes: NotificationType[] = ['SYSTEM', 'LIKE', 'FOLLOW', 'REWARD', 'PUBLISH']

const bootstrapQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).default(20)
})

const markAllSchema = z.object({
  tab: z.enum(['notification', 'reply', 'order', 'dm'])
})

const deliverOrderSchema = z.object({
  deliverable: z.string().trim().min(1).max(4000)
})

const confirmOrderSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  review: z.string().trim().max(500).optional()
})

type NotificationRecord = {
  id: string
  type: NotificationType
  title: string
  body: string | null
  avatar: string | null
  refUrl: string | null
  metadata: Prisma.JsonValue | null
  read: boolean
  createdAt: Date
}

type DmThreadRow = {
  peerId: string
  lastMessageId: string
  lastMessage: string
  lastMessageAt: Date
  lastAuthorId: string
  lastRead: boolean
  unreadCount: number
  peerNickname: string
  peerUsername: string
  peerAvatar: string | null
}

function toMeta(value: Prisma.JsonValue | null | undefined): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, any>
}

function pickText(value: unknown, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function pickNumber(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function getAvatarLabel(actorName: string, fallback: string) {
  const source = actorName || fallback || 'K'
  return source.trim().charAt(0).toUpperCase() || 'K'
}

function getBadgeLabel(tab: 'notification' | 'reply' | 'order' | 'dm') {
  if (tab === 'notification') return '通知'
  if (tab === 'reply') return '回复'
  if (tab === 'order') return '订单'
  return '私信'
}

const demoDmCandidates = [
  {
    username: 'product_xiaolin',
    nickname: '产品经理小林',
    bio: 'Kapibala 消息中心演示账号',
    presenceLabel: '在线 · 通常 5 分钟内回复',
    avatarColor: 'linear-gradient(135deg,#ef8f6b 0%,#9b4dff 100%)',
    quickActions: ['帮我把这个需求拆成下一步', '你先给我一个最小实现方案', '这块我们继续贴近原型细节'],
    messages: [
      {
        direction: 'in',
        content: '我看了你刚整理的学习目标，如果你愿意，我可以帮你把这段需求再拆成更容易执行的下一步。'
      },
      {
        direction: 'out',
        content: '可以，你先帮我把消息面板这一块拆成视觉对齐和真实交互两部分。'
      },
      {
        direction: 'in',
        content: '没问题。我建议先把通知、私信、订单、回复我的信息结构统一，再逐个压样式细节。'
      }
    ]
  },
  {
    username: 'deeplearner_zh',
    nickname: 'deeplearner_zh',
    bio: 'Kapibala 消息中心演示账号',
    presenceLabel: '离线 · 最近 2 小时活跃',
    avatarColor: 'linear-gradient(135deg,#47c6a3 0%,#2e6cff 100%)',
    quickActions: ['继续讲一下块级并行', '给我一个最小实现示例', '这部分适合放到学习树哪里'],
    messages: [
      {
        direction: 'in',
        content: '我补了一条私信示例，方便你继续验证消息面板的列表、详情和发送交互。'
      },
      {
        direction: 'in',
        content: '如果你愿意，我还可以继续补一个第二账号，把双会话切换状态也一起验证掉。'
      }
    ]
  }
] as const

const defaultDmQuickActions = ['你好，我们继续这个话题', '可以给我一个更具体的示例吗', '这部分你建议我先做哪一步'] as const
const avatarGradientPalette = [
  'linear-gradient(135deg,#5b8def 0%,#7c4dff 100%)',
  'linear-gradient(135deg,#ef8f6b 0%,#9b4dff 100%)',
  'linear-gradient(135deg,#47c6a3 0%,#2e6cff 100%)',
  'linear-gradient(135deg,#f3b457 0%,#dd6b4d 100%)',
  'linear-gradient(135deg,#56c3ff 0%,#19a07d 100%)'
] as const

function hashSeed(seed: string) {
  return Array.from(seed).reduce((total, char, index) => total + char.charCodeAt(0) * (index + 1), 0)
}

function getFallbackAvatarColor(seed: string) {
  const normalized = seed.trim() || 'kapibala'
  return avatarGradientPalette[hashSeed(normalized) % avatarGradientPalette.length]
}

function getDmPresentation(username: string, nickname: string) {
  const profile = demoDmCandidates.find((item) => item.username === username)
  if (profile) {
    return {
      avatarColor: profile.avatarColor,
      presenceLabel: profile.presenceLabel,
      quickActions: [...profile.quickActions]
    }
  }

  const seed = username || nickname || 'kapibala'
  return {
    avatarColor: getFallbackAvatarColor(seed),
    presenceLabel: '在线 · 刚刚活跃',
    quickActions: [...defaultDmQuickActions]
  }
}

async function ensureDemoDmSeed(app: FastifyInstance, userId: string) {
  const viewer = await app.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true }
  })
  if (!viewer) return

  const demoCandidates = demoDmCandidates.filter((item) => item.username !== viewer.username)
  if (demoCandidates.length === 0) return

  for (const demoCandidate of demoCandidates) {
    const peer = await app.prisma.user.upsert({
      where: { username: demoCandidate.username },
      update: {
        nickname: demoCandidate.nickname,
        bio: demoCandidate.bio
      },
      create: {
        username: demoCandidate.username,
        nickname: demoCandidate.nickname,
        bio: demoCandidate.bio,
        tags: ['demo', 'message-center']
      },
      select: { id: true }
    })

    const existingMessage = await app.prisma.directMessage.findFirst({
      where: {
        OR: [
          { authorId: peer.id, recipientId: userId },
          { authorId: userId, recipientId: peer.id }
        ]
      },
      select: { id: true }
    })

    if (existingMessage) continue

    for (const message of demoCandidate.messages) {
      await app.prisma.directMessage.create({
        data: {
          authorId: message.direction === 'in' ? peer.id : userId,
          recipientId: message.direction === 'in' ? userId : peer.id,
          content: message.content,
          read: message.direction === 'out'
        }
      })
    }
  }
}

async function getMessageCenterSummary(app: FastifyInstance, userId: string) {
  const [notificationUnread, replyUnread, dmUnread, unreadOrderNotifications] = await Promise.all([
    app.prisma.notification.count({ where: { userId, read: false, type: { in: notificationTypes } } }),
    app.prisma.notification.count({ where: { userId, read: false, type: { in: replyTypes } } }),
    app.prisma.directMessage.count({ where: { recipientId: userId, read: false } }),
    app.prisma.notification.findMany({
      where: { userId, read: false, type: { in: orderTypes } },
      select: { refUrl: true }
    })
  ])

  const orderUnread = new Set(
    unreadOrderNotifications
      .map((item) => item.refUrl)
      .filter((item): item is string => !!item)
  ).size

  return {
    notificationUnread,
    replyUnread,
    dmUnread,
    orderUnread,
    totalUnread: notificationUnread + replyUnread + dmUnread + orderUnread
  }
}

function mapNotificationCard(notification: NotificationRecord, tab: 'notification' | 'reply') {
  const meta = toMeta(notification.metadata)
  const actorName = pickText(meta.actorName, notification.title)
  const actorAvatar = pickText(meta.actorAvatar, notification.avatar || '') || null
  const actorSubtitle = pickText(meta.actorSubtitle, pickText(meta.sourceTitle, ''))
  const title = pickText(meta.listTitle, notification.title)
  const summary = pickText(meta.listSummary, notification.body || '')
  const detailTitle = pickText(meta.detailTitle, title)
  const detailBody = pickText(meta.detailBody, summary)
  const sourceTitle = pickText(meta.sourceTitle)
  const quickActions = Array.isArray(meta.quickActions)
    ? meta.quickActions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []

  return {
    id: notification.id,
    tab,
    unread: !notification.read,
    badgeLabel: getBadgeLabel(tab),
    actorName,
    actorAvatar,
    actorLabel: getAvatarLabel(actorName, title),
    actorSubtitle,
    sourceTitle,
    title,
    summary,
    detailTitle,
    detailBody,
    refUrl: notification.refUrl,
    createdAt: notification.createdAt,
    quickActions,
    meta: meta
  }
}

function getOrderStatusLabel(status: OrderStatus) {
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

async function listNotificationCards(app: FastifyInstance, userId: string, take: number) {
  const rows = await app.prisma.notification.findMany({
    where: { userId, type: { in: notificationTypes } },
    orderBy: { createdAt: 'desc' },
    take
  })
  return rows.map((item) => mapNotificationCard(item as NotificationRecord, 'notification'))
}

async function listReplyCards(app: FastifyInstance, userId: string, take: number) {
  const rows = await app.prisma.notification.findMany({
    where: { userId, type: { in: replyTypes } },
    orderBy: { createdAt: 'desc' },
    take
  })
  return rows.map((item) => mapNotificationCard(item as NotificationRecord, 'reply'))
}

async function listDmThreads(app: FastifyInstance, userId: string, take: number) {
  const rows = await app.prisma.$queryRaw<DmThreadRow[]>(Prisma.sql`
    WITH dm_base AS (
      SELECT
        dm.id,
        dm."authorId",
        dm."recipientId",
        dm.content,
        dm.read,
        dm."createdAt",
        CASE
          WHEN dm."authorId" = ${userId} THEN dm."recipientId"
          ELSE dm."authorId"
        END AS "peerId"
      FROM "DirectMessage" dm
      WHERE dm."authorId" = ${userId} OR dm."recipientId" = ${userId}
    ),
    latest AS (
      SELECT DISTINCT ON ("peerId")
        id,
        "peerId",
        content,
        read,
        "createdAt",
        "authorId"
      FROM dm_base
      ORDER BY "peerId", "createdAt" DESC
    ),
    unread AS (
      SELECT
        "authorId" AS "peerId",
        COUNT(*)::int AS "unreadCount"
      FROM "DirectMessage"
      WHERE "recipientId" = ${userId} AND read = false
      GROUP BY "authorId"
    )
    SELECT
      latest."peerId",
      latest.id AS "lastMessageId",
      latest.content AS "lastMessage",
      latest."createdAt" AS "lastMessageAt",
      latest."authorId" AS "lastAuthorId",
      latest.read AS "lastRead",
      COALESCE(unread."unreadCount", 0)::int AS "unreadCount",
      u.nickname AS "peerNickname",
      u.username AS "peerUsername",
      u.avatar AS "peerAvatar"
    FROM latest
    JOIN "User" u ON u.id = latest."peerId"
    LEFT JOIN unread ON unread."peerId" = latest."peerId"
    ORDER BY latest."createdAt" DESC
    LIMIT ${take}
  `)

  return rows.map((row) => {
    const actorName = row.peerNickname || row.peerUsername
    const presentation = getDmPresentation(row.peerUsername, actorName)

    return {
      id: row.peerId,
      tab: 'dm' as const,
      peerId: row.peerId,
      unread: Number(row.unreadCount || 0) > 0,
      unreadCount: Number(row.unreadCount || 0),
      badgeLabel: getBadgeLabel('dm'),
      actorName,
      actorAvatar: row.peerAvatar,
      actorLabel: getAvatarLabel(actorName, row.peerUsername),
      actorSubtitle: presentation.presenceLabel,
      avatarColor: presentation.avatarColor,
      sourceTitle: '',
      title: row.lastMessage,
      summary: row.lastMessage,
      detailTitle: actorName,
      detailBody: row.lastMessage,
      createdAt: row.lastMessageAt,
      quickActions: presentation.quickActions,
      lastMessageAt: row.lastMessageAt,
      lastMessageId: row.lastMessageId,
      lastMessageDirection: row.lastAuthorId === userId ? 'out' as const : 'in' as const,
      lastMessageRead: row.lastRead,
      subtitle: row.peerUsername,
      avatar: row.peerAvatar
    }
  })
}

async function listOrderCards(app: FastifyInstance, userId: string, take: number) {
  const orders = await app.prisma.serviceOrder.findMany({
    where: {
      OR: [
        { buyerId: userId },
        { sellerId: userId }
      ]
    },
    include: {
      service: { select: { title: true, cover: true } },
      buyer: { select: { id: true, nickname: true, username: true, avatar: true } },
      seller: { select: { id: true, nickname: true, username: true, avatar: true } }
    },
    orderBy: { updatedAt: 'desc' },
    take
  })

  const orderRefs = orders.map((order) => `/orders/${order.id}`)
  const notifications = orderRefs.length
    ? await app.prisma.notification.findMany({
        where: { userId, type: { in: orderTypes }, refUrl: { in: orderRefs } },
        orderBy: { createdAt: 'desc' }
      })
    : []

  const latestNotificationByRef = new Map<string, NotificationRecord>()
  const unreadRefSet = new Set<string>()
  for (const notification of notifications) {
    const refUrl = notification.refUrl || ''
    if (!latestNotificationByRef.has(refUrl)) latestNotificationByRef.set(refUrl, notification as NotificationRecord)
    if (!notification.read && refUrl) unreadRefSet.add(refUrl)
  }

  return orders.map((order) => {
    const refUrl = `/orders/${order.id}`
    const latestNotification = latestNotificationByRef.get(refUrl)
    const meta = latestNotification ? toMeta(latestNotification.metadata) : {}
    const isBuyer = order.buyerId === userId
    const peer = isBuyer ? order.seller : order.buyer
    const actorName = peer.nickname || peer.username
    const title = pickText(meta.listTitle, `订单 #${order.id.slice(-8)} ${getOrderStatusLabel(order.status)}`)
    const summary = pickText(
      meta.listSummary,
      order.deliverable || order.requirement || '订单已创建，等待下一步进展。'
    )
    const detailTitle = pickText(meta.detailTitle, '订单进度更新')
    const detailBody = pickText(
      meta.detailBody,
      order.deliverable || order.requirement || '当前订单暂无补充说明。'
    )

    return {
      id: order.id,
      tab: 'order' as const,
      orderId: order.id,
      unread: unreadRefSet.has(refUrl),
      badgeLabel: getBadgeLabel('order'),
      actorName,
      actorAvatar: peer.avatar,
      actorLabel: getAvatarLabel(actorName, order.service.title),
      actorSubtitle: getOrderStatusLabel(order.status),
      sourceTitle: order.service.title,
      title,
      summary,
      detailTitle,
      detailBody,
      refUrl,
      createdAt: latestNotification?.createdAt || order.updatedAt,
      status: order.status.toLowerCase(),
      statusLabel: getOrderStatusLabel(order.status),
      amount: Number(order.amount),
      requirement: order.requirement,
      deliverable: order.deliverable,
      serviceTitle: order.service.title,
      sellerId: order.sellerId,
      buyerId: order.buyerId,
      peerId: peer.id,
      quickActions: isBuyer
        ? ['确认收货', '联系卖家', '去订单页']
        : ['补充交付说明', '联系买家', '去订单页']
    }
  })
}

async function createOrderNotification(app: FastifyInstance, input: {
  userId: string
  type?: NotificationType
  read?: boolean
  orderId: string
  serviceTitle: string
  actorId?: string
  actorName: string
  actorAvatar?: string | null
  actorSubtitle?: string
  listTitle: string
  listSummary: string
  detailTitle: string
  detailBody: string
}) {
  await app.prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type ?? 'ORDER',
      title: input.listTitle,
      body: input.listSummary,
      avatar: input.actorAvatar || undefined,
      refUrl: `/orders/${input.orderId}`,
      read: input.read ?? false,
      metadata: {
        actorId: input.actorId,
        actorName: input.actorName,
        actorAvatar: input.actorAvatar,
        actorSubtitle: input.actorSubtitle,
        sourceTitle: input.serviceTitle,
        listTitle: input.listTitle,
        listSummary: input.listSummary,
        detailTitle: input.detailTitle,
        detailBody: input.detailBody
      }
    }
  })
}

export function registerMessageCenterRoutes(app: FastifyInstance) {
  app.get('/message-center/bootstrap', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { take } = bootstrapQuerySchema.parse(req.query ?? {})

    await ensureDemoDmSeed(app, userId)

    const [summary, notifications, replies, orders, dmThreads] = await Promise.all([
      getMessageCenterSummary(app, userId),
      listNotificationCards(app, userId, take),
      listReplyCards(app, userId, take),
      listOrderCards(app, userId, take),
      listDmThreads(app, userId, take)
    ])

    return { summary, notifications, replies, orders, dmThreads }
  })

  app.post('/message-center/read-all', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { tab } = markAllSchema.parse(req.body)

    if (tab === 'dm') {
      await app.prisma.directMessage.updateMany({
        where: { recipientId: userId, read: false },
        data: { read: true }
      })
    } else if (tab === 'order') {
      await app.prisma.notification.updateMany({
        where: { userId, type: { in: orderTypes }, read: false },
        data: { read: true }
      })
    } else if (tab === 'reply') {
      await app.prisma.notification.updateMany({
        where: { userId, type: { in: replyTypes }, read: false },
        data: { read: true }
      })
    } else {
      await app.prisma.notification.updateMany({
        where: { userId, type: { in: notificationTypes }, read: false },
        data: { read: true }
      })
    }

    return {
      ok: true,
      summary: await getMessageCenterSummary(app, userId)
    }
  })

  app.post('/message-center/orders/:orderId/read', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { orderId } = req.params as { orderId: string }

    await app.prisma.notification.updateMany({
      where: { userId, type: { in: orderTypes }, refUrl: `/orders/${orderId}`, read: false },
      data: { read: true }
    })

    return {
      ok: true,
      summary: await getMessageCenterSummary(app, userId)
    }
  })

  app.post('/message-center/orders/:orderId/deliver', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { orderId } = req.params as { orderId: string }
    const body = deliverOrderSchema.parse(req.body)

    const order = await app.prisma.serviceOrder.findFirst({
      where: { id: orderId, sellerId: userId, status: { in: ['PENDING', 'CONFIRMED', 'IN_PROGRESS'] } },
      include: {
        service: { select: { title: true } },
        buyer: { select: { id: true, nickname: true, username: true, avatar: true } },
        seller: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或当前状态不可交付')

    const updated = await app.prisma.serviceOrder.update({
      where: { id: orderId },
      data: {
        status: 'IN_PROGRESS',
        deliverable: body.deliverable
      },
      include: {
        service: { select: { title: true } },
        buyer: { select: { id: true, nickname: true, username: true, avatar: true } },
        seller: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })

    const sellerName = updated.seller.nickname || updated.seller.username
    await createOrderNotification(app, {
      userId: updated.buyerId,
      orderId: updated.id,
      serviceTitle: updated.service.title,
      actorId: updated.seller.id,
      actorName: sellerName,
      actorAvatar: updated.seller.avatar,
      actorSubtitle: '待收货',
      listTitle: `订单 #${updated.id.slice(-8)} 已提交交付`,
      listSummary: body.deliverable,
      detailTitle: '订单进度更新',
      detailBody: body.deliverable
    })

    return {
      ok: true,
      order: {
        id: updated.id,
        status: updated.status.toLowerCase(),
        statusLabel: getOrderStatusLabel(updated.status),
        deliverable: updated.deliverable,
        updatedAt: updated.updatedAt
      },
      summary: await getMessageCenterSummary(app, userId)
    }
  })

  app.post('/message-center/orders/:orderId/confirm', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { orderId } = req.params as { orderId: string }
    const body = confirmOrderSchema.parse(req.body)

    const order = await app.prisma.serviceOrder.findFirst({
      where: { id: orderId, buyerId: userId, status: 'IN_PROGRESS' },
      include: {
        service: true,
        seller: { select: { id: true, nickname: true, username: true, avatar: true } },
        buyer: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在或当前状态不可确认收货')

    await app.prisma.$transaction(async (prismaTx) => {
      await prismaTx.serviceOrder.update({
        where: { id: orderId },
        data: {
          status: 'COMPLETED',
          rating: body.rating,
          review: body.review
        }
      })

      await prismaTx.wallet.update({
        where: { userId },
        data: { frozenCny: { decrement: order.amount }, cashCny: { decrement: order.amount } }
      })

      const platformFee = Number(order.amount) * 0.1
      const sellerAmount = Number(order.amount) - platformFee
      await prismaTx.wallet.upsert({
        where: { userId: order.sellerId },
        create: { userId: order.sellerId, cashCny: sellerAmount },
        update: { cashCny: { increment: sellerAmount } }
      })

      await prismaTx.transaction.create({
        data: {
          userId: order.sellerId,
          kind: 'SELL',
          amount: sellerAmount,
          status: 'SUCCESS',
          description: `服务收入：${order.service.title}（已扣除 10% 平台费）`,
          reference: orderId
        }
      })

      const allRatings = await prismaTx.serviceOrder.findMany({
        where: { serviceId: order.serviceId, status: 'COMPLETED', rating: { not: null } },
        select: { rating: true }
      })
      const avgRating = allRatings.length
        ? allRatings.reduce((sum, item) => sum + (item.rating ?? 0), 0) / allRatings.length
        : 0

      await prismaTx.service.update({
        where: { id: order.serviceId },
        data: {
          rating: Math.round(avgRating * 10) / 10,
          reviewsCount: allRatings.length,
          ordersCount: { increment: 1 }
        }
      })
    })

    const buyerName = order.buyer.nickname || order.buyer.username
    const sellerName = order.seller.nickname || order.seller.username
    await Promise.all([
      createOrderNotification(app, {
        userId: order.sellerId,
        type: 'SALE',
        orderId: order.id,
        serviceTitle: order.service.title,
        actorId: order.buyer.id,
        actorName: buyerName,
        actorAvatar: order.buyer.avatar,
        actorSubtitle: '订单已完成',
        listTitle: `订单 #${order.id.slice(-8)} 已确认收货`,
        listSummary: '买家已确认收货，款项已结算到你的钱包。',
        detailTitle: '订单已完成',
        detailBody: '买家已确认收货，当前订单已完成，平台已按规则结算款项。'
      }),
      createOrderNotification(app, {
        userId,
        type: 'REVIEW',
        read: true,
        orderId: order.id,
        serviceTitle: order.service.title,
        actorId: order.seller.id,
        actorName: sellerName,
        actorAvatar: order.seller.avatar,
        actorSubtitle: '订单已完成',
        listTitle: `订单 #${order.id.slice(-8)} 已完成`,
        listSummary: '你已确认收货，订单交易已完成。',
        detailTitle: '订单已完成',
        detailBody: '你已确认收货，当前订单已完成；如仍需沟通，可继续通过私信联系服务商。'
      })
    ])

    return {
      ok: true,
      summary: await getMessageCenterSummary(app, userId)
    }
  })
}
