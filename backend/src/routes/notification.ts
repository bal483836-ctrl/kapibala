import type { FastifyInstance } from 'fastify'

export function registerNotificationRoutes(app: FastifyInstance) {
  app.get('/notifications', { preHandler: app.authenticate }, async (req) => {
    const list = await app.prisma.notification.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
      take: 60
    })
    return list.map((n) => ({
      id: n.id,
      type: n.type.toLowerCase(),
      title: n.title,
      body: n.body,
      read: n.read,
      avatar: n.avatar,
      refUrl: n.refUrl,
      createdAt: n.createdAt
    }))
  })

  app.post('/notifications/:id/read', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as any).id as string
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
