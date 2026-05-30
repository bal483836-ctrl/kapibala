/**
 * 通知路由模块
 * 模块职责：站内通知列表、单条/全部标记已读
 * 主要端点分类：
 *   - 查询：/notifications
 *   - 标记已读：/notifications/:id/read、/notifications/read-all
 * 涉及表/服务：Notification、DirectMessage；ws 实时事件
 */
import type { FastifyInstance } from 'fastify'
import { publishRealtimeEvent } from './ws.js'

// 中文摘要：将通知行映射为前端 DTO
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

// 中文摘要：聚合通知与私信的未读计数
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
  // 中文摘要：分页查询当前用户的通知列表
  app.get('/notifications', { preHandler: app.authenticate }, async (req) => {
    const q = req.query as { page?: string; limit?: string; unreadOnly?: string }
    const page = Math.max(1, parseInt(q.page || '1'))
    const limit = Math.min(100, Math.max(1, parseInt(q.limit || '60')))
    const skip = (page - 1) * limit
    const baseWhere: any = { userId: req.user!.sub }
    const where: any = q.unreadOnly === 'true' ? { ...baseWhere, read: false } : baseWhere
    const [total, unreadCount, list] = await Promise.all([
      app.prisma.notification.count({ where: baseWhere }),
      app.prisma.notification.count({ where: { userId: req.user!.sub, read: false } }),
      app.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    ])
    const items = list.map((notification) => mapNotification(notification))
    return { total, unreadCount, page, pageSize: limit, hasMore: page * limit < total, items }
  })

  // 中文摘要：将指定通知标记为已读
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

  // 中文摘要：将当前用户的全部未读通知标记为已读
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
