import type { FastifyInstance } from 'fastify'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { publishRealtimeEvent } from './ws.js'

const inboxQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).optional()
})

const sendDmSchema = z.object({
  content: z.string().trim().min(1).max(2000)
})

type NotificationRow = {
  id: string
  type: string
  title: string
  body: string | null
  read: boolean
  avatar: string | null
  refUrl: string | null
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

function mapNotification(notification: NotificationRow) {
  return {
    id: notification.id,
    type: notification.type.toLowerCase(),
    title: notification.title,
    body: notification.body,
    read: notification.read,
    avatar: notification.avatar,
    refUrl: notification.refUrl,
    createdAt: notification.createdAt
  }
}

function mapDmMessage(
  message: { id: string; authorId: string; recipientId: string; content: string; read: boolean; createdAt: Date },
  viewerId: string
) {
  return {
    id: message.id,
    authorId: message.authorId,
    recipientId: message.recipientId,
    peerId: message.authorId === viewerId ? message.recipientId : message.authorId,
    content: message.content,
    read: message.read,
    createdAt: message.createdAt,
    direction: message.authorId === viewerId ? 'out' : 'in'
  }
}

function mapDmThread(row: DmThreadRow, viewerId: string) {
  return {
    id: row.peerId,
    peerId: row.peerId,
    title: row.peerNickname || row.peerUsername,
    subtitle: row.peerUsername,
    avatar: row.peerAvatar,
    lastMessageId: row.lastMessageId,
    lastMessage: row.lastMessage,
    lastMessageAt: row.lastMessageAt,
    lastMessageDirection: row.lastAuthorId === viewerId ? 'out' : 'in',
    lastMessageRead: row.lastRead,
    unreadCount: Number(row.unreadCount || 0)
  }
}

async function getInboxSummary(app: FastifyInstance, userId: string) {
  const [notificationsUnread, dmUnread] = await Promise.all([
    app.prisma.notification.count({ where: { userId, read: false } }),
    app.prisma.directMessage.count({ where: { recipientId: userId, read: false } })
  ])

  return {
    notificationsUnread,
    dmUnread,
    totalUnread: notificationsUnread + dmUnread
  }
}

async function listNotifications(app: FastifyInstance, userId: string, take = 60) {
  const list = await app.prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take
  })

  return list.map((notification) => mapNotification(notification))
}

async function listDmThreads(app: FastifyInstance, userId: string, take = 40) {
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

  return rows.map((row) => mapDmThread(row, userId))
}

export function registerInboxRoutes(app: FastifyInstance) {
  app.get('/inbox/bootstrap', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { take } = inboxQuerySchema.parse(req.query ?? {})

    const [summary, notifications, dmThreads] = await Promise.all([
      getInboxSummary(app, userId),
      listNotifications(app, userId, Math.min(take ?? 40, 60)),
      listDmThreads(app, userId, take ?? 30)
    ])

    return { summary, notifications, dmThreads }
  })

  app.get('/inbox/summary', { preHandler: app.authenticate }, async (req) => {
    return getInboxSummary(app, req.user!.sub)
  })

  app.get('/inbox/notifications', { preHandler: app.authenticate }, async (req) => {
    const { take } = inboxQuerySchema.parse(req.query ?? {})
    return listNotifications(app, req.user!.sub, Math.min(take ?? 60, 100))
  })

  app.get('/inbox/dm/threads', { preHandler: app.authenticate }, async (req) => {
    const { take } = inboxQuerySchema.parse(req.query ?? {})
    return listDmThreads(app, req.user!.sub, take ?? 40)
  })

  app.get('/inbox/dm/threads/:peerId/messages', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { peerId } = req.params as { peerId: string }
    const { take } = inboxQuerySchema.parse(req.query ?? {})

    const messages = await app.prisma.directMessage.findMany({
      where: {
        OR: [
          { authorId: userId, recipientId: peerId },
          { authorId: peerId, recipientId: userId }
        ]
      },
      orderBy: { createdAt: 'desc' },
      take: take ?? 50
    })

    return messages.reverse().map((message) => mapDmMessage(message, userId))
  })

  app.post('/inbox/dm/threads/:peerId/messages', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { peerId } = req.params as { peerId: string }
    const { content } = sendDmSchema.parse(req.body)

    if (peerId === userId) throw app.httpErrors.badRequest('不能给自己发送私信')

    const peer = await app.prisma.user.findUnique({
      where: { id: peerId },
      select: { id: true, nickname: true, username: true, avatar: true }
    })
    if (!peer) throw app.httpErrors.notFound('会话对象不存在')

    const sender = await app.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, nickname: true, username: true, avatar: true }
    })
    if (!sender) throw app.httpErrors.unauthorized('用户不存在')

    const message = await app.prisma.directMessage.create({
      data: { authorId: userId, recipientId: peerId, content }
    })

    const [recipientSummary, senderSummary] = await Promise.all([
      getInboxSummary(app, peerId),
      getInboxSummary(app, userId)
    ])

    const senderThread = {
      id: peer.id,
      peerId: peer.id,
      title: peer.nickname || peer.username,
      subtitle: peer.username,
      avatar: peer.avatar,
      lastMessageId: message.id,
      lastMessage: message.content,
      lastMessageAt: message.createdAt,
      lastMessageDirection: 'out' as const,
      lastMessageRead: true,
      unreadCount: 0
    }

    const recipientThread = {
      id: sender.id,
      peerId: sender.id,
      title: sender.nickname || sender.username,
      subtitle: sender.username,
      avatar: sender.avatar,
      lastMessageId: message.id,
      lastMessage: message.content,
      lastMessageAt: message.createdAt,
      lastMessageDirection: 'in' as const,
      lastMessageRead: false,
      unreadCount: recipientSummary.dmUnread
    }

    await Promise.all([
      publishRealtimeEvent(userId, {
        type: 'inbox.dm.message',
        scope: 'self',
        summary: senderSummary,
        thread: senderThread,
        message: mapDmMessage(message, userId)
      }),
      publishRealtimeEvent(peerId, {
        type: 'inbox.dm.message',
        scope: 'peer',
        summary: recipientSummary,
        thread: recipientThread,
        message: mapDmMessage(message, peerId)
      })
    ])

    return {
      message: mapDmMessage(message, userId),
      thread: senderThread,
      summary: senderSummary
    }
  })

  app.post('/inbox/dm/threads/:peerId/read', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const { peerId } = req.params as { peerId: string }

    await app.prisma.directMessage.updateMany({
      where: { authorId: peerId, recipientId: userId, read: false },
      data: { read: true }
    })

    const summary = await getInboxSummary(app, userId)
    await publishRealtimeEvent(userId, {
      type: 'inbox.dm.read',
      peerId,
      summary
    })

    return { ok: true, summary }
  })
}
