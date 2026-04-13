import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publicUser } from '../services/auth.js'
import { cacheDel, cacheGet, cacheSet } from '../db/redis.js'

export function registerUserRoutes(app: FastifyInstance) {
  app.get('/users/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const user = await app.prisma.user.findUnique({
      where: { id },
      include: {
        _count: { select: { posts: true, followers: true, follows: true } }
      }
    })
    if (!user) throw app.httpErrors.notFound('用户不存在')
    let isFollowing = false
    if (req.user?.sub) {
      const rel = await app.prisma.follow.findUnique({ where: { fromUserId_toUserId: { fromUserId: req.user.sub, toUserId: id } } })
      isFollowing = !!rel
    }
    return {
      ...publicUser(user),
      followers: user._count.followers,
      following: user._count.follows,
      postsCount: user._count.posts,
      isFollowing
    }
  })

  app.put('/users/me', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      nickname: z.string().min(1).max(30).optional(),
      bio: z.string().max(400).optional(),
      avatar: z.string().url().optional(),
      tags: z.array(z.string()).max(10).optional()
    }).parse(req.body)
    const u = await app.prisma.user.update({ where: { id: req.user!.sub }, data: body })
    await cacheDel(`user:${u.id}`)
    return publicUser(u)
  })

  app.post('/users/:id/follow', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    if (id === req.user!.sub) throw app.httpErrors.badRequest('不能关注自己')
    const existing = await app.prisma.follow.findUnique({
      where: { fromUserId_toUserId: { fromUserId: req.user!.sub, toUserId: id } }
    })
    if (existing) {
      await app.prisma.follow.delete({ where: { id: existing.id } })
      return { following: false }
    }
    await app.prisma.follow.create({ data: { fromUserId: req.user!.sub, toUserId: id } })
    await app.prisma.notification.create({
      data: { userId: id, type: 'FOLLOW', title: '新关注者', body: '有用户关注了你', refUrl: `/author/${req.user!.sub}` }
    })
    return { following: true }
  })

  app.get('/users/me/stats', { preHandler: app.authenticate }, async (req) => {
    const key = `stats:${req.user!.sub}`
    const cached = await cacheGet<Record<string, number>>(key)
    if (cached) return cached
    const [posts, notes, likes, views] = await Promise.all([
      app.prisma.post.count({ where: { authorId: req.user!.sub, deletedAt: null } }),
      app.prisma.note.count({ where: { ownerId: req.user!.sub } }),
      app.prisma.post.aggregate({ _sum: { likesCount: true }, where: { authorId: req.user!.sub } }),
      app.prisma.post.aggregate({ _sum: { viewsCount: true }, where: { authorId: req.user!.sub } })
    ])
    const result = { posts, notes, likes: likes._sum.likesCount || 0, views: views._sum.viewsCount || 0 }
    await cacheSet(key, result, 60)
    return result
  })
}
