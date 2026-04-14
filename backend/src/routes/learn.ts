import type { FastifyInstance } from 'fastify'

export function registerLearnRoutes(app: FastifyInstance) {
  app.get('/learn/tracks', { preHandler: app.optionalAuth }, async (req) => {
    const tracks = await app.prisma.learnTrack.findMany({
      orderBy: { orderIndex: 'asc' },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })

    const userId = req.user?.sub
    const progressRows = userId
      ? await app.prisma.learnProgress.findMany({ where: { userId } })
      : []
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )

    return tracks.map((track: (typeof tracks)[number]) => {
      const nodes = track.nodes.map((node: (typeof track.nodes)[number]) => ({
        ...node,
        done: progressMap.get(node.id)?.done || false
      }))
      const doneCount = nodes.filter((node: (typeof nodes)[number]) => node.done).length

      return {
        id: track.id,
        title: track.title,
        description: track.description,
        color: track.color,
        progress: nodes.length ? doneCount / nodes.length : 0,
        nodes
      }
    })
  })

  app.get('/learn/tracks/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const track = await app.prisma.learnTrack.findUnique({
      where: { id },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })
    if (!track) throw app.httpErrors.notFound()

    const userId = req.user?.sub
    const progressRows = userId
      ? await app.prisma.learnProgress.findMany({
          where: {
            userId,
            nodeId: { in: track.nodes.map((node: (typeof track.nodes)[number]) => node.id) }
          }
        })
      : []
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )
    const nodes = track.nodes.map((node: (typeof track.nodes)[number]) => ({
      ...node,
      done: progressMap.get(node.id)?.done || false
    }))
    const doneCount = nodes.filter((node: (typeof nodes)[number]) => node.done).length

    return {
      id: track.id,
      title: track.title,
      description: track.description,
      color: track.color,
      progress: nodes.length ? doneCount / nodes.length : 0,
      nodes
    }
  })

  app.get('/learn/nodes/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const node = await app.prisma.learnNode.findUnique({ where: { id } })
    if (!node) throw app.httpErrors.notFound()
    return node
  })

  app.post('/learn/nodes/:id/complete', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.learnProgress.findUnique({
      where: { userId_nodeId: { userId: req.user!.sub, nodeId: id } }
    })

    if (existing) {
      await app.prisma.learnProgress.update({
        where: { id: existing.id },
        data: { done: true, doneAt: new Date() }
      })
    } else {
      await app.prisma.learnProgress.create({
        data: { userId: req.user!.sub, nodeId: id, done: true, doneAt: new Date() }
      })
    }

    await app.prisma.user.update({
      where: { id: req.user!.sub },
      data: { points: { increment: 10 } }
    })

    const node = await app.prisma.learnNode.findUnique({ where: { id } })
    if (!node) return { progress: 0 }

    const [total, done] = await Promise.all([
      app.prisma.learnNode.count({ where: { trackId: node.trackId } }),
      app.prisma.learnProgress.count({
        where: { userId: req.user!.sub, done: true, node: { trackId: node.trackId } }
      })
    ])

    return { progress: total ? done / total : 0 }
  })
}
