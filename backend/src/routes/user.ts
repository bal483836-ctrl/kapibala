import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publicUser } from '../services/auth.js'
import { cacheDel, cacheGet, cacheSet } from '../db/redis.js'

const followListQuerySchema = z.object({
  tab: z.enum(['following', 'followers']).default('following'),
  take: z.coerce.number().int().min(1).max(100).default(50)
})

const recentListQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).default(20)
})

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

  app.get('/users/me/follows', { preHandler: app.authenticate }, async (req) => {
    const { tab, take } = followListQuerySchema.parse(req.query || {})
    const userId = req.user!.sub

    if (tab === 'following') {
      const items = await app.prisma.follow.findMany({
        where: { fromUserId: userId },
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          toUser: {
            include: {
              _count: { select: { posts: true, followers: true, follows: true } }
            }
          }
        }
      })

      return items.map((item) => ({
        ...publicUser(item.toUser),
        followers: item.toUser._count.followers,
        following: item.toUser._count.follows,
        postsCount: item.toUser._count.posts,
        isFollowing: true,
        followedAt: item.createdAt
      }))
    }

    const items = await app.prisma.follow.findMany({
      where: { toUserId: userId },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        fromUser: {
          include: {
            _count: { select: { posts: true, followers: true, follows: true } }
          }
        }
      }
    })

    const followingIds = new Set(
      (await app.prisma.follow.findMany({
        where: { fromUserId: userId, toUserId: { in: items.map((item) => item.fromUserId) } },
        select: { toUserId: true }
      })).map((item) => item.toUserId)
    )

    return items.map((item) => ({
      ...publicUser(item.fromUser),
      followers: item.fromUser._count.followers,
      following: item.fromUser._count.follows,
      postsCount: item.fromUser._count.posts,
      isFollowing: followingIds.has(item.fromUserId),
      followedAt: item.createdAt
    }))
  })

  app.get('/users/me/bookmarks', { preHandler: app.authenticate }, async (req) => {
    const { take } = recentListQuerySchema.parse(req.query || {})
    const items = await app.prisma.bookmark.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        post: {
          include: { author: true }
        }
      }
    })

    return items.map((item) => ({
      id: item.id,
      postId: item.postId,
      title: item.post.title,
      author: item.post.author.nickname || item.post.author.username,
      createdAt: item.createdAt,
      refUrl: `/post/${item.postId}`
    }))
  })

  app.get('/users/me/history', { preHandler: app.authenticate }, async (req) => {
    const { take } = recentListQuerySchema.parse(req.query || {})
    const [bookmarks, learnProgress] = await Promise.all([
      app.prisma.bookmark.findMany({
        where: { userId: req.user!.sub },
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          post: {
            include: { author: true }
          }
        }
      }),
      app.prisma.learnProgress.findMany({
        where: { userId: req.user!.sub, done: true },
        orderBy: { updatedAt: 'desc' },
        take,
        include: {
          node: {
            include: { track: true }
          }
        }
      })
    ])

    return [
      ...bookmarks.map((item) => ({
        id: `bookmark:${item.id}`,
        type: '收藏',
        title: item.post.title,
        subtitle: item.post.author.nickname || item.post.author.username,
        createdAt: item.createdAt,
        refUrl: `/post/${item.postId}`
      })),
      ...learnProgress.map((item) => ({
        id: `learn:${item.id}`,
        type: '学习',
        title: item.node.title,
        subtitle: item.node.track.title,
        createdAt: item.doneAt || item.updatedAt,
        refUrl: '/learn'
      }))
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, take)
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
