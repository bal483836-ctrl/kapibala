import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { cacheDel, cacheGet, cacheSet } from '../db/redis.js'
import { publishTrackEvent } from '../services/community-events.js'
import { getPublicPostsCacheKey, shouldCachePublicPostsQuery } from '../lib/hot-path.js'
import { publishGlobalRealtimeEvent } from './ws.js'

const CreatePost = z.object({
  title: z.string().min(1).max(240),
  excerpt: z.string().max(400).optional(),
  contentMarkdown: z.string().default(''),
  cover: z.string().url().optional().nullable(),
  tags: z.array(z.string()).max(20).default([]),
  type: z.enum(['article', 'video', 'question', 'announcement']).default('article'),
  category: z.string().optional(),
  visibility: z.enum(['public', 'unlisted', 'private']).default('public'),
  // 单帖付费（与专栏付费独立）
  pricing: z.enum(['free', 'paid']).optional(),
  price: z.number().min(0).max(99999).multipleOf(0.01).optional(),
  previewLength: z.number().int().min(0).max(5000).optional(),
})

function postToDto(post: any) {
  return {
    id: post.id,
    title: post.title,
    excerpt: post.excerpt,
    cover: post.cover,
    contentMarkdown: post.contentMarkdown,
    contentHtml: post.contentHtml,
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username,
          nickname: post.author.nickname,
          avatar: post.author.avatar,
          bio: post.author.bio,
          followersCount: post.author._count?.followers ?? post.author.followersCount ?? 0,
          postsCount: post.author._count?.posts ?? post.author.postsCount ?? 0,
          likesCount: post.author.likesReceived ?? post.author.likesCount ?? 0,
        }
      : undefined,
    tags: post.tags,
    category: post.category,
    type: post.type.toLowerCase(),
    isPaid: post.isPaid ?? false,
    likes: post.likesCount,
    comments: post.commentsCount,
    commentsCount: post.commentsCount,
    views: post.viewsCount,
    collects: post.collectsCount,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt
  }
}

export function registerPostRoutes(app: FastifyInstance) {
  app.get('/posts', { preHandler: app.optionalAuth }, async (req) => {
    const q = z
      .object({
        page: z.coerce.number().min(1).default(1),
        pageSize: z.coerce.number().min(1).max(50).default(20),
        tab: z.enum(['recommend', 'following', 'latest', 'featured', 'video', 'hot']).default('latest'),
        tag: z.string().optional(),
        author: z.string().optional(),
        category: z.string().optional(),
        sort: z.enum(['latest', 'hot', 'featured']).optional()
      })
      .parse(req.query)

    // 排除公告类型帖子：公告由管理员独立管理，不应出现在社区帖子流中
    // 先审后发：只展示审核通过的帖子（作者查看自己帖子时可看到所有状态）
    const where: any = { deletedAt: null, visibility: 'PUBLIC', type: { not: 'ANNOUNCEMENT' }, reviewStatus: 'approved' }
    const useCache = shouldCachePublicPostsQuery(q, req.user?.sub)
    const cacheKey = useCache ? getPublicPostsCacheKey(q) : null
    if (q.tag) where.tags = { has: q.tag }
    if (q.author) where.authorId = q.author
    if (q.category) where.category = q.category
    if (q.tab === 'featured') where.featured = true
    if (q.tab === 'video') where.type = 'VIDEO'

    if (q.tab === 'following' && req.user?.sub) {
      const follows = await app.prisma.follow.findMany({
        where: { fromUserId: req.user.sub },
        select: { toUserId: true }
      })
      where.authorId = { in: follows.map((follow: (typeof follows)[number]) => follow.toUserId) }
    }

    const orderBy: any =
      q.tab === 'recommend'
        ? [{ score: 'desc' }, { createdAt: 'desc' }]
        : q.tab === 'hot' || q.sort === 'hot'
          ? [{ score: 'desc' }, { likesCount: 'desc' }, { createdAt: 'desc' }]
          : [{ publishedAt: 'desc' }, { createdAt: 'desc' }]

    if (cacheKey) {
      const cached = await cacheGet<{
        total: number
        page: number
        pageSize: number
        hasMore: boolean
        items: ReturnType<typeof postToDto>[]
      }>(cacheKey)
      if (cached) return cached
    }

    const [total, items] = await Promise.all([
      app.prisma.post.count({ where }),
      app.prisma.post.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true }
      })
    ])

    const response = {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(postToDto)
    }

    if (cacheKey) await cacheSet(cacheKey, response, 30)
    return response
  })

  app.get('/posts/hot', async () => {
    const cached = await cacheGet<any[]>('posts:hot')
    if (cached) return cached

    const list = await app.prisma.post.findMany({
      where: { deletedAt: null, visibility: 'PUBLIC', reviewStatus: 'approved' },
      orderBy: [{ score: 'desc' }],
      take: 10,
      include: { author: true }
    })
    const dto = list.map(postToDto)
    await cacheSet('posts:hot', dto, 60)
    return dto
  })

  app.get('/posts/trending-tags', async () => {
    const cached = await cacheGet<any[]>('tags:trending')
    if (cached) return cached

    const rows = await app.prisma
      .$queryRaw<Array<{ tag: string; count: bigint }>>`
        SELECT unnest(tags) AS tag, COUNT(*)::bigint AS count
        FROM "Post" WHERE "deletedAt" IS NULL AND visibility = 'PUBLIC' AND "reviewStatus" = 'approved'
        GROUP BY tag ORDER BY count DESC LIMIT 16
      `
      .catch(() => [])
    const dto = rows.map((row: (typeof rows)[number]) => ({ tag: row.tag, count: Number(row.count) }))
    await cacheSet('tags:trending', dto, 300)
    return dto
  })

  app.get('/posts/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const post = await app.prisma.post.findUnique({
      where: { id },
      include: {
        author: {
          include: {
            _count: { select: { followers: true, posts: true } }
          }
        }
      }
    })
    if (!post || post.deletedAt) throw app.httpErrors.notFound()

    // 先审后发：非作者本人访问未审核通过的帖子时返回 404
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === post.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview && post.reviewStatus !== 'approved') {
      throw app.httpErrors.notFound()
    }

    // 付费专栏内的帖子：未订阅用户只能看到元信息，正文 / 投币区不返回
    let columnAccess: { hasAccess: boolean; reason: string; column?: { id: string; title: string; pricing: string; price: number; subscriptionPlans: any } } | null = null
    if (!isOwner && !isPreview && post.category && post.category.startsWith('column:')) {
      const columnId = post.category.slice('column:'.length)
      const col = await app.prisma.column.findUnique({ where: { id: columnId } })
      if (col && col.pricing !== 'free') {
        const { checkColumnAccess, resolveSubscriptionPlans } = await import('../services/column-subscription-settlement.js')
        const access = await checkColumnAccess(app.prisma, {
          columnId: col.id,
          pricing: col.pricing,
          authorId: col.authorId,
          viewerId: req.user?.sub,
          viewerRole: (req.user as any)?.role,
        })
        columnAccess = {
          hasAccess: access.hasAccess,
          reason: access.reason,
          column: {
            id: col.id,
            title: col.title,
            pricing: col.pricing,
            price: Number(col.price),
            subscriptionPlans: resolveSubscriptionPlans((col as any).subscriptionPlans, Number(col.price)),
          },
        }
      }
    }

    // 只有有访问权才计入阅读数，避免 paywall 撞墙也计 +1
    if (!columnAccess || columnAccess.hasAccess) {
      app.prisma.post.update({ where: { id }, data: { viewsCount: { increment: 1 } } }).catch(() => undefined)
    }

    const dto = postToDto(post) as any
    // 单帖付费（独立于专栏，不在付费专栏下也可使用）：未购买时只显示 previewLength 字符
    const postPricing = (post as any).pricing ?? 'free'
    const postPrice = Number((post as any).price ?? 0)
    const previewLength = Math.max(0, Number((post as any).previewLength ?? 300))
    dto.pricing = postPricing
    dto.price = postPrice
    dto.previewLength = previewLength
    let postPaid = false
    let postPurchased = false
    if (postPricing !== 'free' && postPrice > 0 && !isOwner && !isPreview) {
      const viewerRole = String((req.user as any)?.role || '').toUpperCase()
      const isAdmin = ['ADMIN', 'MODERATOR'].includes(viewerRole)
      if (!isAdmin) {
        postPaid = true
        if (req.user?.sub) {
          const { isResourcePurchased } = await import('../services/resource-purchase.js')
          postPurchased = await isResourcePurchased(app.prisma, req.user.sub, 'post', post.id)
        }
      }
    }
    dto.isPaid = postPaid
    dto.isPurchased = postPurchased
    if (columnAccess && !columnAccess.hasAccess) {
      // 撞 paywall：只保留摘要 + 封面 + 标题 + 作者，删除正文
      dto.contentMarkdown = ''
      dto.contentHtml = ''
      dto.locked = true
      dto.lockReason = 'paid_column'
      dto.column = columnAccess.column
    } else if (postPaid && !postPurchased) {
      // 单帖付费 paywall：只露 previewLength 字符的预览
      const fullMd = String(post.contentMarkdown || '')
      dto.contentMarkdown = previewLength > 0 ? fullMd.slice(0, previewLength) : ''
      dto.contentHtml = ''  // HTML 难以安全截断，统一不返回
      dto.previewEllipsis = fullMd.length > previewLength
      dto.locked = true
      dto.lockReason = 'paid_post'
      if (columnAccess) dto.column = columnAccess.column
    } else if (columnAccess) {
      dto.locked = false
      dto.column = columnAccess.column
    }
    if (dto.author) {
      const [authorLikes, publicPostsCount, followersCount, followingRel] = await Promise.all([
        app.prisma.post.aggregate({ _sum: { likesCount: true }, where: { authorId: post.authorId, deletedAt: null, type: { not: 'ANNOUNCEMENT' }, visibility: 'PUBLIC', reviewStatus: 'approved' } }),
        app.prisma.post.count({ where: { authorId: post.authorId, deletedAt: null, type: { not: 'ANNOUNCEMENT' }, visibility: 'PUBLIC', reviewStatus: 'approved' } }),
        app.prisma.follow.count({ where: { toUserId: post.authorId } }),
        req.user?.sub ? app.prisma.follow.findUnique({ where: { fromUserId_toUserId: { fromUserId: req.user.sub, toUserId: post.authorId } } }) : Promise.resolve(null)
      ])
      dto.author.likesCount = authorLikes._sum.likesCount || 0
      dto.author.postsCount = publicPostsCount
      dto.author.followersCount = followersCount
      dto.author.followers = followersCount
      dto.author.isFollowing = Boolean(followingRel)
    }
    // 为作者本人附加审核状态和原因
    if (isOwner) {
      dto.reviewStatus = post.reviewStatus || 'pending'
      dto.reviewNote = (post as any).reviewNote || null
    }
    if (req.user?.sub) {
      const [liked, saved] = await Promise.all([
        app.prisma.like.findFirst({ where: { userId: req.user.sub, postId: id } }),
        app.prisma.bookmark.findUnique({ where: { userId_targetType_targetId: { userId: req.user.sub, targetType: 'post', targetId: id } } })
      ])
      dto.isLiked = !!liked
      dto.isBookmarked = !!saved
    }
    return dto
  })

  app.post('/posts', { preHandler: app.authenticate }, async (req) => {
    const body = CreatePost.parse(req.body)
    const excerpt = body.excerpt || body.contentMarkdown.replace(/[#*_`>]/g, '').slice(0, 180)
    const pricing = body.pricing ?? 'free'
    const price = body.price ?? 0
    if (pricing !== 'free' && price <= 0) {
      throw app.httpErrors.badRequest('付费帖子必须设置价格 > 0')
    }
    const post = await app.prisma.post.create({
      data: {
        authorId: req.user!.sub,
        title: body.title,
        excerpt,
        contentMarkdown: body.contentMarkdown,
        cover: body.cover || null,
        tags: body.tags,
        type: body.type.toUpperCase() as any,
        category: body.category,
        visibility: body.visibility.toUpperCase() as any,
        reviewStatus: 'pending',  // 先审后发：新帖子默认待审核
        publishedAt: new Date(),
        pricing,
        price,
        previewLength: body.previewLength ?? 300,
      } as any,
      include: { author: true }
    })
    await cacheDel('posts:hot', 'tags:trending')

    // 实时同步：广播新内容提交事件，通知管理后台刷新审核队列
    void publishGlobalRealtimeEvent({
      type: 'content.submitted',
      contentType: 'post',
      contentId: post.id,
      title: post.title,
      authorId: req.user!.sub,
      ts: Date.now(),
    })

    const dto = postToDto(post) as any
    dto.reviewStatus = 'pending'
    dto.message = '内容已提交，等待管理员审核后将在社区展示'
    return dto
  })

  app.put('/posts/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = CreatePost.partial().parse(req.body)
    const existing = await app.prisma.post.findUnique({ where: { id } })
    if (!existing || existing.authorId !== req.user!.sub) throw app.httpErrors.forbidden()
    if (body.pricing && body.pricing !== 'free' && (body.price ?? Number((existing as any).price ?? 0)) <= 0) {
      throw app.httpErrors.badRequest('付费帖子必须设置价格 > 0')
    }

    const post = await app.prisma.post.update({
      where: { id },
      data: {
        ...body,
        type: body.type ? (body.type.toUpperCase() as any) : undefined,
        visibility: body.visibility ? (body.visibility.toUpperCase() as any) : undefined,
        reviewStatus: 'pending',  // 修改后重新进入审核
        reviewNote: null,
      } as any,
      include: { author: true }
    })
    await cacheDel('posts:hot')
    const dto = postToDto(post) as any
    dto.reviewStatus = 'pending'
    dto.message = '内容已修改，等待管理员重新审核'
    return dto
  })

  app.delete('/posts/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.post.findUnique({ where: { id } })
    if (!existing || existing.authorId !== req.user!.sub) throw app.httpErrors.forbidden()

    await app.prisma.post.update({ where: { id }, data: { deletedAt: new Date() } })
    await cacheDel('posts:hot')
    return { ok: true }
  })

  app.post('/posts/:id/like', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.like.findFirst({ where: { userId: req.user!.sub, postId: id } })
    if (existing) {
      await app.prisma.$transaction([
        app.prisma.like.delete({ where: { id: existing.id } }),
        app.prisma.post.update({ where: { id }, data: { likesCount: { decrement: 1 } } })
      ])
      const updated = await app.prisma.post.findUnique({ where: { id }, select: { likesCount: true } })
      return { liked: false, likes: updated?.likesCount || 0 }
    }

    try {
      const [, updated] = await app.prisma.$transaction([
        app.prisma.like.create({ data: { userId: req.user!.sub, postId: id } }),
        app.prisma.post.update({ where: { id }, data: { likesCount: { increment: 1 } } })
      ])

      if (updated.authorId !== req.user!.sub) {
        app.prisma.user.findUnique({
          where: { id: req.user!.sub },
          select: { id: true, nickname: true, username: true, avatar: true }
        }).then((actor) => {
          const actorName = actor?.nickname || actor?.username || '新用户'
          return app.prisma.notification.create({
            data: {
              userId: updated.authorId,
              type: 'LIKE',
              title: '收到新点赞',
              body: `有人喜欢了《${updated.title}》`,
              refUrl: `/post/${id}`,
              avatar: actor?.avatar || undefined,
              metadata: {
                actorId: actor?.id,
                actorName,
                actorAvatar: actor?.avatar,
                sourceTitle: updated.title,
                listTitle: '点赞了你的文章',
                listSummary: `${actorName} 刚刚点赞了《${updated.title}》，建议及时回到评论区互动。`,
                detailTitle: '内容互动提醒',
                detailBody: `${actorName} 刚刚点赞了你的文章《${updated.title}》。该内容可继续通过评论区互动提升转化。`
              }
            }
          })
        }).catch(() => undefined)
      }

      // 埋点：点赞帖子
      publishTrackEvent({
        eventName: 'community.post.liked',
        category: 'community',
        userId: req.user!.sub,
        properties: { postId: id, authorId: updated.authorId },
        context: { platform: 'api', ip: req.ip },
      }).catch(() => undefined)

      return { liked: true, likes: updated.likesCount }
    } catch (err: any) {
      // 并发/重复点赞撞唯一约束(P2002)：幂等返回当前状态，不重复计数、不报 500
      if (err?.code === 'P2002') {
        const cur = await app.prisma.post.findUnique({ where: { id }, select: { likesCount: true } })
        return { liked: true, likes: cur?.likesCount ?? 0 }
      }
      throw err
    }
  })

  app.post('/posts/:id/bookmark', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.bookmark.findUnique({
      where: { userId_targetType_targetId: { userId: req.user!.sub, targetType: 'post', targetId: id } }
    })
    if (existing) {
      await app.prisma.bookmark.delete({ where: { id: existing.id } })
      await app.prisma.post.update({ where: { id }, data: { collectsCount: { decrement: 1 } } })
      return { bookmarked: false }
    }

    await app.prisma.bookmark.create({ data: { userId: req.user!.sub, targetType: 'post', targetId: id, postId: id } })
    await app.prisma.post.update({ where: { id }, data: { collectsCount: { increment: 1 } } })
    // 埋点：收藏帖子
    publishTrackEvent({
      eventName: 'community.post.bookmarked',
      category: 'community',
      userId: req.user!.sub,
      properties: { postId: id },
      context: { platform: 'api', ip: req.ip },
    }).catch(() => undefined)
    return { bookmarked: true }
  })

  app.get('/posts/:id/comments', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const userId = req.user?.sub
    const list = await app.prisma.comment.findMany({
      where: { postId: id, deletedAt: null, parentId: null },
      orderBy: { createdAt: 'asc' },
      include: { author: true, replies: { where: { deletedAt: null }, include: { author: true }, orderBy: { createdAt: 'asc' } } }
    })
    // 获取当前用户对评论的点赞状态
    let likedCommentIds = new Set<string>()
    if (userId) {
      const commentIds = list.flatMap((c) => [c.id, ...c.replies.map((r) => r.id)])
      const likes = await app.prisma.like.findMany({
        where: { userId, commentId: { in: commentIds } },
        select: { commentId: true }
      }).catch(() => [])
      likedCommentIds = new Set(likes.map((l) => l.commentId).filter(Boolean) as string[])
    }
    const items = list.map((comment: (typeof list)[number]) => ({
      id: comment.id,
      postId: comment.postId,
      content: comment.content,
      likes: comment.likesCount,
      isLiked: likedCommentIds.has(comment.id),
      createdAt: comment.createdAt,
      author: comment.author
        ? { id: comment.author.id, username: comment.author.username, nickname: comment.author.nickname, avatar: comment.author.avatar }
        : undefined,
      replies: comment.replies.map((reply: (typeof comment.replies)[number]) => ({
        id: reply.id,
        postId: reply.postId,
        content: reply.content,
        likes: reply.likesCount ?? 0,
        isLiked: likedCommentIds.has(reply.id),
        createdAt: reply.createdAt,
        author: reply.author ? { id: reply.author.id, username: reply.author.username, nickname: reply.author.nickname, avatar: reply.author.avatar } : undefined,
        replies: []
      }))
    }))
    return { total: items.length, items }
  })


  app.post('/posts/:id/comments', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = z.object({ content: z.string().min(1).max(2000), parentId: z.string().optional() }).parse(req.body)

    const [post, parentComment, actor] = await Promise.all([
      app.prisma.post.findUnique({ where: { id }, select: { id: true, title: true, authorId: true } }),
      body.parentId
        ? app.prisma.comment.findUnique({
            where: { id: body.parentId },
            include: { author: { select: { id: true, nickname: true, username: true, avatar: true } } }
          })
        : Promise.resolve(null),
      app.prisma.user.findUnique({
        where: { id: req.user!.sub },
        select: { id: true, nickname: true, username: true, avatar: true }
      })
    ])

    if (!post) throw app.httpErrors.notFound('帖子不存在')
    if (body.parentId && (!parentComment || parentComment.postId !== id)) {
      throw app.httpErrors.badRequest('回复目标不存在')
    }

    const comment = await app.prisma.comment.create({
      data: { postId: id, authorId: req.user!.sub, content: body.content, parentId: body.parentId },
      include: { author: true }
    })
    await app.prisma.post.update({ where: { id }, data: { commentsCount: { increment: 1 } } })

    const actorName = actor?.nickname || actor?.username || '新用户'
    const replyTargets = new Map<string, { type: 'COMMENT' | 'MENTION'; listTitle: string; detailTitle: string; detailBody: string }>()

    if (post.authorId !== req.user!.sub) {
      replyTargets.set(post.authorId, {
        type: 'COMMENT',
        listTitle: body.parentId ? '回复了你在帖子下的评论' : '回复了你在帖子下的评论',
        detailTitle: body.parentId ? '回复了你在帖子下的评论' : '回复了你在帖子下的评论',
        detailBody: `${actorName} 在《${post.title}》下回复了你：${body.content}`
      })
    }

    if (parentComment?.authorId && parentComment.authorId !== req.user!.sub) {
      replyTargets.set(parentComment.authorId, {
        type: 'MENTION',
        listTitle: '回复了你在帖子下的评论',
        detailTitle: '回复了你在帖子下的评论',
        detailBody: `${actorName} 回复了你在《${post.title}》下的评论：${body.content}`
      })
    }

    await Promise.all(
      [...replyTargets.entries()].map(([targetUserId, meta]) =>
        app.prisma.notification.create({
          data: {
            userId: targetUserId,
            type: meta.type,
            title: meta.listTitle,
            body: body.content,
            avatar: actor?.avatar || undefined,
            refUrl: `/post/${id}`,
            metadata: {
              actorId: actor?.id,
              actorName,
              actorAvatar: actor?.avatar,
              sourceTitle: post.title,
              listTitle: meta.listTitle,
              listSummary: body.content,
              detailTitle: meta.detailTitle,
              detailBody: meta.detailBody,
              commentId: comment.id,
              parentId: body.parentId || null,
              quickActions: ['点击查看上下文', '继续讨论这个技术点']
            }
          }
        })
      )
    )

    // 埋点：评论帖子
    publishTrackEvent({
      eventName: 'community.post.commented',
      category: 'community',
      userId: req.user!.sub,
      properties: { postId: id, commentId: comment.id, isReply: !!body.parentId },
      context: { platform: 'api', ip: req.ip },
    }).catch(() => undefined)

    return {
      id: comment.id,
      postId: comment.postId,
      content: comment.content,
      likes: 0,
      createdAt: comment.createdAt,
      author: comment.author ? { id: comment.author.id, nickname: comment.author.nickname, avatar: comment.author.avatar } : undefined
    }
  })

  // 用户忽略建议直接发布帖子
  app.post('/posts/:id/publish-with-suggestion', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const post = await app.prisma.post.findUnique({ where: { id } })
    if (!post) throw app.httpErrors.notFound('内容不存在')
    if (post.authorId !== userId) throw app.httpErrors.forbidden('无权操作')
    if ((post as any).reviewStatus !== 'suggested') throw app.httpErrors.badRequest('当前状态不允许直接发布')
    await app.prisma.post.update({
      where: { id },
      data: {
        reviewStatus: 'approved',
        publishedWithSuggestion: true,
        visibility: 'PUBLIC',
        publishedAt: post.publishedAt || new Date(),
        deletedAt: null,
      } as any
    })
    return { ok: true }
  })

  // 用户忽略建议直接发布服务
  app.post('/services/:id/publish-with-suggestion', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const service = await app.prisma.service.findUnique({ where: { id } })
    if (!service) throw app.httpErrors.notFound('服务不存在')
    if (service.authorId !== userId) throw app.httpErrors.forbidden('无权操作')
    if (service.status !== 'DRAFT') throw app.httpErrors.badRequest('当前状态不允许直接发布')
    await app.prisma.service.update({
      where: { id },
      data: { status: 'ACTIVE' }
    })
    return { ok: true }
  })

  // ── 评论点赞 ──────────────────────────────────────────────────────────────────────────────
  app.post('/comments/:commentId/like', { preHandler: app.authenticate }, async (req) => {
    const { commentId } = req.params as { commentId: string }
    const userId = req.user!.sub
    const comment = await app.prisma.comment.findUnique({ where: { id: commentId } })
    if (!comment || comment.deletedAt) throw app.httpErrors.notFound('评论不存在')
    const existing = await app.prisma.like.findFirst({ where: { userId, commentId } })
    if (existing) {
      await app.prisma.$transaction([
        app.prisma.like.delete({ where: { id: existing.id } }),
        app.prisma.comment.update({ where: { id: commentId }, data: { likesCount: { decrement: 1 } } })
      ])
      const updated = await app.prisma.comment.findUnique({ where: { id: commentId }, select: { likesCount: true } })
      return { liked: false, likes: updated?.likesCount ?? 0 }
    }
    try {
      const [, updated] = await app.prisma.$transaction([
        app.prisma.like.create({ data: { userId, commentId } }),
        app.prisma.comment.update({ where: { id: commentId }, data: { likesCount: { increment: 1 } } })
      ])
      return { liked: true, likes: updated.likesCount }
    } catch (err: any) {
      // 并发/重复点赞撞唯一约束(P2002)：幂等返回当前状态
      if (err?.code === 'P2002') {
        const cur = await app.prisma.comment.findUnique({ where: { id: commentId }, select: { likesCount: true } })
        return { liked: true, likes: cur?.likesCount ?? 0 }
      }
      throw err
    }
  })

  // ── 删除评论（作者或帖子作者可删除） ──────────────────────────────────────────────────────
  app.delete('/comments/:commentId', { preHandler: app.authenticate }, async (req) => {
    const { commentId } = req.params as { commentId: string }
    const userId = req.user!.sub
    const comment = await app.prisma.comment.findUnique({
      where: { id: commentId },
      include: { post: { select: { authorId: true } } }
    })
    if (!comment || comment.deletedAt) throw app.httpErrors.notFound('评论不存在')
    const isAuthor = comment.authorId === userId
    const isPostAuthor = comment.post?.authorId === userId
    if (!isAuthor && !isPostAuthor) throw app.httpErrors.forbidden('无权删除此评论')
    await app.prisma.$transaction([
      app.prisma.comment.update({ where: { id: commentId }, data: { deletedAt: new Date(), content: '[该评论已被删除]' } }),
      app.prisma.post.update({ where: { id: comment.postId }, data: { commentsCount: { decrement: 1 } } })
    ])
    return { ok: true }
  })

  // ── 收藏帖子（通用 Bookmark 接口） ────────────────────────────────────────────────────────
  app.delete('/posts/:id/bookmark', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    await app.prisma.bookmark.deleteMany({
      where: { userId, targetType: 'post', targetId: id }
    }).catch(() => null)
    await app.prisma.bookmark.deleteMany({
      where: { userId, postId: id }
    }).catch(() => null)
    return { bookmarked: false }
  })
}
