import type { FastifyInstance } from 'fastify'
import { publishRealtimeEvent } from './ws.js'

function mapNotification(notification: {
  id: string
  type: string
  title: string
  body: string | null
  read: boolean
  avatar: string | null
  refUrl: string | null
  createdAt: Date
}) {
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

async function getNotificationSummary(app: FastifyInstance, userId: string) {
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

export function registerNotificationRoutes(app: FastifyInstance) {
  app.get('/notifications', { preHandler: app.authenticate }, async (req) => {
    const list = await app.prisma.notification.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
      take: 60
    })

    return list.map((notification) => mapNotification(notification))
  })

  app.post('/notifications/:id/read', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const id = (req.params as { id: string }).id

    await app.prisma.notification.updateMany({
      where: { id, userId },
      data: { read: true }
    })

    const summary = await getNotificationSummary(app, userId)
    await publishRealtimeEvent(userId, {
      type: 'inbox.notifications.read',
      id,
      summary
    })

    return { ok: true, summary }
  })

  app.post('/notifications/read-all', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub

    await app.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true }
    })

    const summary = await getNotificationSummary(app, userId)
    await publishRealtimeEvent(userId, {
      type: 'inbox.notifications.read-all',
      summary
    })

    return { ok: true, summary }
  })
}
