import type { FastifyInstance } from 'fastify'

export function registerNotificationRoutes(app: FastifyInstance) {
  app.get('/notifications', { preHandler: app.authenticate }, async (req) => {
    const list = await app.prisma.notification.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
      take: 60
    })

    return list.map((notification: (typeof list)[number]) => ({
      id: notification.id,
      type: notification.type.toLowerCase(),
      title: notification.title,
      body: notification.body,
      read: notification.read,
      avatar: notification.avatar,
      refUrl: notification.refUrl,
      createdAt: notification.createdAt
    }))
  })

  app.post('/notifications/:id/read', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    await app.prisma.notification.updateMany({
      where: { id, userId: req.user!.sub },
      data: { read: true }
    })
    return { ok: true }
  })

  app.post('/notifications/read-all', { preHandler: app.authenticate }, async (req) => {
    await app.prisma.notification.updateMany({
      where: { userId: req.user!.sub, read: false },
      data: { read: true }
    })
    return { ok: true }
  })
}
