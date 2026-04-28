import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publicUser } from '../services/auth.js'
import { cacheDel, cacheGet, cacheSet } from '../db/redis.js'
import { publishTrackEvent } from '../services/community-events.js'

const followListQuerySchema = z.object({
  tab: z.enum(['following', 'followers']).default('following'),
  take: z.coerce.number().int().min(1).max(100).default(50)
})

const recentListQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).default(20)
})

const historyListQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(100).default(20),
  tab: z.enum(['all', 'browse', 'learn', 'download']).default('all')
})

function mapBookmarkItem(item: any) {
  // 兼容新旧 schema：优先使用 targetType/targetId，降级到 postId
  const targetType = item.targetType || 'post'
  const targetId = item.targetId || item.postId
  const title = item.targetTitle || item.post?.title || '未知内容'
  const author = item.post?.author?.nickname || item.post?.author?.username || ''
  const refUrlMap: Record<string, string> = {
    post: `/post/${targetId}`,
    video: `/video/${targetId}`,
    idea: `/ideas/${targetId}`,
    tool: `/tools/${targetId}`,
    resource: `/resource/${targetId}`,
  }
  return {
    id: item.id,
    postId: item.postId || null,
    targetType,
    targetId,
    title,
    author,
    cover: item.targetCover || item.post?.cover || null,
    createdAt: item.createdAt,
    refUrl: refUrlMap[targetType] || `/post/${targetId}`,
    folderId: item.folderId || null,
    folderName: item.folder?.name || '默认收藏夹',
    type: targetType
  }
}

function mapSubscriptionItem(item: any) {
  return {
    id: item.id,
    title: item.column.title,
    authorName: item.column.author.nickname || item.column.author.username,
    amount: Number(item.column.price || 0),
    priceLabel: item.column.pricing === 'free' ? '免费订阅' : `¥${Number(item.column.price || 0)}/${item.column.frequency || '月'}`,
    createdAt: item.createdAt,
    refUrl: `/plaza/columns/${item.columnId}`
  }
}

async function buildBookmarkFolders(app: FastifyInstance, userId: string, bookmarkItems: ReturnType<typeof mapBookmarkItem>[]) {
  try {
    // 从数据库获取真实的收藏夹列表
    const dbFolders = await app.prisma.bookmarkFolder.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { _count: { select: { bookmarks: true } } },
    })
    return dbFolders.map((f: any) => ({
      id: f.id,
      name: f.name,
      description: f.description || '',
      icon: f.icon || '📁',
      isDefault: f.isDefault,
      itemCount: f._count.bookmarks,
      updatedAt: f.updatedAt,
    }))
  } catch (error) {
    app.log.warn({ err: error, userId }, 'profile bookmark folders query failed; building fallback folders')
    const folders = new Map<string, { id: string; name: string; itemCount: number; updatedAt: Date | string }>()
    for (const item of bookmarkItems) {
      const id = item.folderId || 'default'
      const name = item.folderName || '默认收藏夹'
      const current = folders.get(id)
      if (current) {
        current.itemCount += 1
        if (new Date(item.createdAt).getTime() > new Date(current.updatedAt).getTime()) current.updatedAt = item.createdAt
      } else {
        folders.set(id, { id, name, itemCount: 1, updatedAt: item.createdAt })
      }
    }
    return Array.from(folders.values()).map((folder) => ({
      ...folder,
      description: '',
      icon: '📁',
      isDefault: folder.id === 'default'
    }))
  }
}

async function getBookmarks(app: FastifyInstance, userId: string, take: number) {
  try {
    const items = await app.prisma.bookmark.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        post: { include: { author: true } },
        folder: { select: { id: true, name: true, icon: true } },
      }
    })
    return items.map(mapBookmarkItem)
  } catch (error) {
    app.log.warn({ err: error, userId }, 'profile bookmarks query failed; returning empty list')
    return []
  }
}

async function getSubscriptions(app: FastifyInstance, userId: string, take: number) {
  const items = await app.prisma.columnSubscription.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take,
    include: {
      column: {
        include: {
          author: { select: { id: true, nickname: true, username: true } }
        }
      }
    }
  })
  return items.map(mapSubscriptionItem)
}

async function getProfileStats(app: FastifyInstance, userId: string) {
  const key = `stats:${userId}`
  const cached = await cacheGet<Record<string, number>>(key)
  if (cached) return cached

  const safeNumber = async (label: string, getter: () => Promise<number>) => {
    try {
      return await getter()
    } catch (error) {
      app.log.warn({ err: error, userId, label }, 'profile stats query failed; using zero')
      return 0
    }
  }

  const [posts, notes, likes, views, followers, following, favorites, subscribers] = await Promise.all([
    // 公告由管理员独立管理，不计入社区用户的帖子数据
    safeNumber('posts', () => app.prisma.post.count({ where: { authorId: userId, deletedAt: null, type: { not: 'ANNOUNCEMENT' } } })),
    safeNumber('notes', () => app.prisma.note.count({ where: { ownerId: userId } })),
    safeNumber('likes', async () => {
      const result = await app.prisma.post.aggregate({ _sum: { likesCount: true }, where: { authorId: userId, deletedAt: null, type: { not: 'ANNOUNCEMENT' } } })
      return result._sum.likesCount || 0
    }),
    safeNumber('views', async () => {
      const result = await app.prisma.post.aggregate({ _sum: { viewsCount: true }, where: { authorId: userId, deletedAt: null, type: { not: 'ANNOUNCEMENT' } } })
      return result._sum.viewsCount || 0
    }),
    safeNumber('followers', () => app.prisma.follow.count({ where: { toUserId: userId } })),
    safeNumber('following', () => app.prisma.follow.count({ where: { fromUserId: userId } })),
    safeNumber('favorites', () => app.prisma.bookmark.count({ where: { userId } })),
    safeNumber('subscribers', () => app.prisma.columnSubscription.count({ where: { userId } }))
  ])

  const result = { posts, notes, likes, views, followers, following, favorites, subscribers }
  await cacheSet(key, result, 60)
  return result
}

type HistoryTab = 'all' | 'browse' | 'learn' | 'download'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function stringProp(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function historyPageTitle(path?: string, routeName?: string, fallback?: string) {
  const routeLabelMap: Record<string, string> = {
    home: '首页',
    search: '搜索',
    space: '我的空间',
    notes: '笔记',
    plaza: '广场',
    'plaza-detail': '广场详情',
    tools: 'AI 工具',
    video: '视频专区',
    videoDetail: '视频播放',
    learn: '学习',
    idea: 'Idea',
    'idea-detail': 'Idea 详情',
    post: '帖子详情',
    'order-list': '我的订单',
    'order-detail': '订单详情',
    author: '作者主页',
    profile: '个人中心',
    settings: '设置'
  }
  if (routeName && routeLabelMap[routeName]) return routeLabelMap[routeName]
  if (fallback) return fallback
  if (!path || path === '/') return '首页'
  if (path.startsWith('/post/')) return '帖子详情'
  if (path.startsWith('/idea/')) return 'Idea 详情'
  if (path.startsWith('/video/')) return '视频播放'
  if (path.startsWith('/author/')) return '作者主页'
  return path
}

function resourceLabel(resourceType?: string) {
  const val = String(resourceType || '').toLowerCase()
  const map: Record<string, string> = {
    model: '模型',
    dataset: '数据集',
    tool: '工具',
    skill: '技能',
    mcp: 'MCP 服务',
    video: '视频',
    service: '服务'
  }
  return map[val] || '资源'
}

function resourceRef(resourceType?: string, resourceId?: string) {
  if (!resourceId) return '/profile?tab=wallet'
  const val = String(resourceType || '').toLowerCase()
  if (val === 'model') return `/models/${resourceId}`
  if (val === 'dataset') return `/datasets/${resourceId}`
  if (val === 'tool') return `/tools/${resourceId}`
  if (val === 'skill') return `/skills/${resourceId}`
  if (val === 'mcp') return `/mcp/${resourceId}`
  if (val === 'video') return `/video/${resourceId}`
  if (val === 'service') return `/services/${resourceId}`
  return '/profile?tab=wallet'
}

function mapTrackEventToHistory(item: { id: string; eventName: string; properties: unknown; context: unknown; occurredAt: Date }) {
  const props = asRecord(item.properties)
  const context = asRecord(item.context)
  const path = stringProp(props, 'path') || stringProp(context, 'page') || stringProp(props, 'url')
  const routeName = stringProp(props, 'page')
  const title = stringProp(props, 'title') || historyPageTitle(path, routeName)
  const resourceType = stringProp(props, 'resourceType') || stringProp(props, 'type')
  const resourceId = stringProp(props, 'resourceId') || stringProp(props, 'id')

  if (item.eventName === 'resource.downloaded') {
    const label = resourceLabel(resourceType)
    return {
      id: `track:${item.id}`,
      type: '下载',
      title: stringProp(props, 'title') || `${label}资源下载`,
      subtitle: resourceId || label,
      createdAt: item.occurredAt,
      refUrl: resourceRef(resourceType, resourceId),
      metaLabel: '资源下载记录'
    }
  }

  if (item.eventName === 'search.queried') {
    const query = stringProp(props, 'query')
    return {
      id: `track:${item.id}`,
      type: '浏览',
      title: query ? `搜索「${query}」` : '搜索内容',
      subtitle: stringProp(props, 'scope') || '站内搜索',
      createdAt: item.occurredAt,
      refUrl: query ? `/search?q=${encodeURIComponent(query)}` : '/search',
      metaLabel: '搜索记录'
    }
  }

  if (item.eventName === 'resource.viewed') {
    const label = resourceLabel(resourceType)
    return {
      id: `track:${item.id}`,
      type: '浏览',
      title: stringProp(props, 'title') || `浏览${label}资源`,
      subtitle: resourceId || label,
      createdAt: item.occurredAt,
      refUrl: resourceRef(resourceType, resourceId),
      metaLabel: '资源浏览'
    }
  }

  return {
    id: `track:${item.id}`,
    type: '浏览',
    title: `浏览${title}`,
    subtitle: path || '页面访问',
    createdAt: item.occurredAt,
    refUrl: path || '/',
    metaLabel: item.eventName === 'social.profile.viewed' ? '主页访问' : '页面浏览'
  }
}

async function getHistory(app: FastifyInstance, userId: string, take: number, tab: HistoryTab) {
  const includeBrowse = tab === 'all' || tab === 'browse'
  const includeLearn = tab === 'all' || tab === 'learn'
  const includeDownload = tab === 'all' || tab === 'download'

  const [learnProgressResult, purchasesResult, orderTransactionsResult, trackEventsResult] = await Promise.allSettled([
    includeLearn ? app.prisma.learnProgress.findMany({
      where: { userId, done: true },
      orderBy: { updatedAt: 'desc' },
      take,
      include: {
        node: {
          include: { track: true }
        }
      }
    }) : Promise.resolve([]),
    includeDownload ? app.prisma.resourcePurchase.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take
    }) : Promise.resolve([]),
    includeDownload ? app.prisma.transaction.findMany({
      where: {
        userId,
        status: 'SUCCESS',
        kind: { in: ['BUY', 'SUB'] }
      },
      orderBy: { createdAt: 'desc' },
      take
    }) : Promise.resolve([]),
    (includeBrowse || includeDownload) ? app.prisma.trackEvent.findMany({
      where: {
        userId,
        internal: false,
        eventName: {
          in: includeBrowse && includeDownload
            ? ['page.viewed', 'community.post.viewed', 'resource.viewed', 'resource.downloaded', 'social.profile.viewed', 'search.queried', 'search.result.clicked']
            : includeDownload
              ? ['resource.downloaded']
              : ['page.viewed', 'community.post.viewed', 'resource.viewed', 'social.profile.viewed', 'search.queried', 'search.result.clicked']
        }
      },
      orderBy: { occurredAt: 'desc' },
      take: take * 4,
      select: { id: true, eventName: true, properties: true, context: true, occurredAt: true }
    }) : Promise.resolve([])
  ])

  if (learnProgressResult.status === 'rejected') app.log.warn({ err: learnProgressResult.reason, userId }, 'profile learn history query failed')
  if (purchasesResult.status === 'rejected') app.log.warn({ err: purchasesResult.reason, userId }, 'profile purchase history query failed')
  if (orderTransactionsResult.status === 'rejected') app.log.warn({ err: orderTransactionsResult.reason, userId }, 'profile transaction history query failed')
  if (trackEventsResult.status === 'rejected') app.log.warn({ err: trackEventsResult.reason, userId }, 'profile track history query failed')

  const learnProgress = learnProgressResult.status === 'fulfilled' ? learnProgressResult.value : []
  const purchases = purchasesResult.status === 'fulfilled' ? purchasesResult.value : []
  const orderTransactions = orderTransactionsResult.status === 'fulfilled' ? orderTransactionsResult.value : []
  const trackEvents = trackEventsResult.status === 'fulfilled' ? trackEventsResult.value : []

  const rows = [
    ...trackEvents.map(mapTrackEventToHistory),
    ...learnProgress.map((item) => ({
      id: `learn:${item.id}`,
      type: '学习',
      title: item.node.title,
      subtitle: item.node.track.title,
      createdAt: item.doneAt || item.updatedAt,
      refUrl: '/learn',
      metaLabel: '已完成学习节点'
    })),
    ...purchases.map((item) => ({
      id: `purchase:${item.id}`,
      type: '下载',
      title: `${item.resourceType.toUpperCase()} 资源已解锁`,
      subtitle: item.resourceId,
      createdAt: item.createdAt,
      refUrl: resourceRef(item.resourceType, item.resourceId),
      metaLabel: '资源购买记录'
    })),
    ...orderTransactions.map((item) => ({
      id: `transaction:${item.id}`,
      type: '下载',
      title: item.description || '内容交易记录',
      subtitle: item.kind === 'SUB' ? '订阅支付' : '资源购买',
      createdAt: item.createdAt,
      refUrl: '/profile?tab=wallet',
      metaLabel: '钱包交易记录'
    }))
  ]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const seen = new Set<string>()
  return rows.filter((item) => {
    const normalizedType = item.type === '学习' ? 'learn' : item.type === '下载' ? 'download' : 'browse'
    if (tab !== 'all' && normalizedType !== tab) return false
    const key = `${normalizedType}:${item.refUrl}:${item.title}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, take)
}

export function registerUserRoutes(app: FastifyInstance) {
  app.get('/users/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const [user, postsCount] = await Promise.all([
      app.prisma.user.findUnique({
        where: { id },
        include: { _count: { select: { followers: true, follows: true } } }
      }),
      // 公告由管理员独立管理，不计入社区用户的帖子数
      app.prisma.post.count({ where: { authorId: id, deletedAt: null, type: { not: 'ANNOUNCEMENT' } } })
    ])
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
      postsCount,
      isFollowing
    }
  })

  app.put('/users/me', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      nickname: z.string().min(1).max(30).optional(),
      bio: z.string().max(400).optional(),
      avatar: z.string().max(500).optional(),
      headline: z.string().max(120).optional(),
      website: z.string().max(200).optional(),
      github: z.string().max(200).optional(),
      location: z.string().max(120).optional(),
      avatarColor: z.string().max(200).optional(),
      coverImage: z.string().max(500).optional(),
      tags: z.array(z.string()).max(10).optional()
    }).parse(req.body)
    const u = await app.prisma.user.update({ where: { id: req.user!.sub }, data: body })
    await cacheDel(`user:${u.id}`)
    await cacheDel(`stats:${u.id}`)
    void publishTrackEvent({
      eventName: 'user.profile.updated',
      category: 'user',
      userId: req.user!.sub,
      properties: { fields: Object.keys(body) },
    })
    return publicUser(u)
  })

  app.post('/users/:id/follow', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    if (id === req.user!.sub) throw app.httpErrors.badRequest('不能关注自己')
    const actor = await app.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { id: true, nickname: true, username: true, avatar: true }
    })
    const existing = await app.prisma.follow.findUnique({
      where: { fromUserId_toUserId: { fromUserId: req.user!.sub, toUserId: id } }
    })
    if (existing) {
      await app.prisma.follow.delete({ where: { id: existing.id } })
      await Promise.allSettled([cacheDel(`stats:${req.user!.sub}`), cacheDel(`stats:${id}`)])
      void publishTrackEvent({
        eventName: 'social.user.unfollowed',
        category: 'social',
        userId: req.user!.sub,
        properties: { targetUserId: id },
      })
      return { following: false }
    }
    await app.prisma.follow.create({ data: { fromUserId: req.user!.sub, toUserId: id } })
    void publishTrackEvent({
      eventName: 'social.user.followed',
      category: 'social',
      userId: req.user!.sub,
      properties: { targetUserId: id },
    })
    await app.prisma.notification.create({
      data: {
        userId: id,
        type: 'FOLLOW',
        title: '新关注者',
        body: `${actor?.nickname || actor?.username || '有用户'} 关注了你`,
        refUrl: `/author/${req.user!.sub}`,
        avatar: actor?.avatar || undefined
      }
    })
    await Promise.allSettled([cacheDel(`stats:${req.user!.sub}`), cacheDel(`stats:${id}`)])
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

  app.get('/users/me/subscriptions', { preHandler: app.authenticate }, async (req) => {
    const { take } = recentListQuerySchema.parse(req.query || {})
    return getSubscriptions(app, req.user!.sub, take)
  })

  app.get('/users/me/bookmarks', { preHandler: app.authenticate }, async (req) => {
    const { take } = recentListQuerySchema.parse(req.query || {})
    return getBookmarks(app, req.user!.sub, take)
  })

  app.get('/users/me/history', { preHandler: app.authenticate }, async (req) => {
    const { take, tab } = historyListQuerySchema.parse(req.query || {})
    return getHistory(app, req.user!.sub, take, tab)
  })

  app.delete('/users/me/history', { preHandler: app.authenticate }, async (req) => {
    const { tab } = historyListQuerySchema.pick({ tab: true }).parse(req.query || {})
    const eventNames = tab === 'download'
      ? ['resource.downloaded']
      : tab === 'learn'
        ? []
        : ['page.viewed', 'community.post.viewed', 'resource.viewed', 'social.profile.viewed', 'search.queried', 'search.result.clicked', 'resource.downloaded']

    if (eventNames.length > 0) {
      await app.prisma.trackEvent.deleteMany({
        where: {
          userId: req.user!.sub,
          eventName: { in: eventNames }
        }
      })
    }

    return { ok: true, cleared: eventNames.length > 0 }
  })

  app.get('/users/me/stats', { preHandler: app.authenticate }, async (req) => {
    return getProfileStats(app, req.user!.sub)
  })

  app.get('/users/me/overview', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const [profile, stats, bookmarks, history, subscriptions] = await Promise.all([
      app.prisma.user.findUnique({ where: { id: userId } }),
      getProfileStats(app, userId),
      getBookmarks(app, userId, 20),
      getHistory(app, userId, 20, 'all'),
      getSubscriptions(app, userId, 20)
    ])

    if (!profile) throw app.httpErrors.notFound('用户不存在')

    return {
      profile: publicUser(profile),
      stats,
      folders: await buildBookmarkFolders(app, userId, bookmarks),
      bookmarks,
      history,
      subscriptions
    }
  })

  // 获取用户自己的内容列表（含审核状态）
  app.get('/users/me/contents', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const q = (req.query as any) || {}
    const type = q.type as string | undefined  // all | post | idea | service | resource
    const page = Math.max(1, parseInt(q.page || '1', 10))
    const pageSize = Math.min(50, Math.max(1, parseInt(q.pageSize || '20', 10)))
    const skip = (page - 1) * pageSize

    const results: any[] = []

    if (!type || type === 'all' || type === 'post') {
      const posts = await app.prisma.post.findMany({
        where: { authorId: userId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, visibility: true, reviewStatus: true, reviewNote: true, publishedWithSuggestion: true, createdAt: true, publishedAt: true, cover: true, viewsCount: true, likesCount: true, collectsCount: true, rewardsCount: true }
      })
      posts.forEach((p: any) => results.push({
        id: p.id, kind: 'post', title: p.title,
        reviewStatus: p.reviewStatus || (p.visibility === 'PUBLIC' ? 'approved' : 'pending'),
        reviewNote: p.reviewNote || null,
        publishedWithSuggestion: p.publishedWithSuggestion || false,
        cover: p.cover || null,
        viewsCount: p.viewsCount || 0,
        likesCount: p.likesCount || 0,
        collectsCount: p.collectsCount || 0,
        rewardsCount: p.rewardsCount || 0,
        createdAt: p.createdAt, publishedAt: p.publishedAt,
        refUrl: `/post/${p.id}`
      }))
    }

    if (!type || type === 'all' || type === 'idea') {
      const ideas = await app.prisma.idea.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, slug: true, reviewStatus: true, reviewNote: true, publishedWithSuggestion: true, createdAt: true, publishedAt: true, cover: true, viewsCount: true, likesCount: true, rewardsCount: true }
      })
      ideas.forEach((i: any) => results.push({
        id: i.id, kind: 'idea', title: i.name,
        reviewStatus: i.reviewStatus || 'pending',
        reviewNote: i.reviewNote || null,
        publishedWithSuggestion: i.publishedWithSuggestion || false,
        cover: i.cover || null,
        viewsCount: i.viewsCount || 0,
        likesCount: i.likesCount || 0,
        collectsCount: 0,
        rewardsCount: i.rewardsCount || 0,
        createdAt: i.createdAt, publishedAt: i.publishedAt,
        refUrl: `/ideas/${i.slug}`
      }))
    }

    if (!type || type === 'all' || type === 'service') {
      const services = await app.prisma.service.findMany({
        where: { authorId: userId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, status: true, createdAt: true, cover: true }
      })
      services.forEach((s: any) => {
        const reviewStatus = s.status === 'ACTIVE' ? 'approved'
          : s.status === 'REJECTED' ? 'rejected'
          : s.status === 'DRAFT' ? 'suggested'
          : 'pending'
        results.push({
          id: s.id, kind: 'service', title: s.title,
          reviewStatus,
          reviewNote: null,
          publishedWithSuggestion: false,
          cover: s.cover || null,
          createdAt: s.createdAt, publishedAt: null,
          refUrl: `/plaza/services/${s.id}`
        })
      })
    }

    // 资源类（通过 SearchProjection 获取审核状态）
    if (!type || type === 'all' || type === 'resource') {
      const resourceTypes = ['model', 'dataset', 'skill', 'mcp', 'video', 'tool']
      for (const rt of resourceTypes) {
        let items: any[] = []
        try {
          if (rt === 'model') items = await app.prisma.model.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, displayName: true, createdAt: true, likesCount: true, rewardsCount: true } })
          else if (rt === 'dataset') items = await app.prisma.dataset.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, createdAt: true, rewardsCount: true } })
          else if (rt === 'skill') items = await app.prisma.skill.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, createdAt: true, likesCount: true, rewardsCount: true } })
          else if (rt === 'mcp') items = await app.prisma.mcpServer.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, createdAt: true, rewardsCount: true } })
          else if (rt === 'video') items = await app.prisma.video.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, title: true, createdAt: true, viewsCount: true, likesCount: true, rewardsCount: true } })
          else if (rt === 'tool') items = await app.prisma.tool.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, createdAt: true, rewardsCount: true } })
        } catch (_e) {
          // 表不存在或迁移未完成时静默跳过，避免整个接口 500
          continue
        }
        if (!items.length) continue
        const projections = await app.prisma.searchProjection.findMany({
          where: { sourceType: rt, sourceId: { in: items.map((i: any) => i.id) } },
          select: { sourceId: true, visibility: true, payload: true }
        })
        const projMap = new Map(projections.map((p: any) => [p.sourceId, p]))
        items.forEach((item: any) => {
          const proj = projMap.get(item.id)
          const action = (proj?.payload as any)?.moderationAction
          const reviewStatus = action === 'approve' || action === 'publish' ? 'approved'
            : action === 'reject' ? 'rejected'
            : action === 'suggest' ? 'suggested'
            : action === 'pause' ? 'paused'
            : 'pending'
          results.push({
            id: item.id, kind: rt,
            title: item.displayName || item.name || item.title || '未命名',
            reviewStatus,
            reviewNote: (proj?.payload as any)?.reason || null,
            publishedWithSuggestion: false,
            cover: null,
            viewsCount: item.viewsCount || 0,
            likesCount: item.likesCount || 0,
            collectsCount: 0,
            rewardsCount: item.rewardsCount || 0,
            createdAt: item.createdAt, publishedAt: null,
            refUrl: `/${rt === 'mcp' ? 'mcp' : rt + 's'}/${item.id}`
          })
        })
      }
    }

    results.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    const total = results.length
    const items = results.slice(skip, skip + pageSize)
    return { total, page, pageSize, hasMore: skip + pageSize < total, items }
  })
}
