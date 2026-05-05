import type { FastifyInstance } from 'fastify'
import { cacheGet, cacheSet } from '../db/redis.js'
import { getSearchCacheKey, normalizeSearchQuery } from '../lib/hot-path.js'
import { publishTrackEvent } from '../services/community-events.js'

export function registerSearchRoutes(app: FastifyInstance) {
  app.get('/search', async (req) => {
    const rawQuery = (((req.query as { q?: string }).q as string | undefined) || '').trim()
    const scope = ((req.query as { scope?: string }).scope as string | undefined) || ''
    const normalizedQuery = normalizeSearchQuery(rawQuery)

    if (normalizedQuery.length < 2) {
      return { notes: [], posts: [], users: [], tools: [], models: [], datasets: [], videos: [], skills: [], mcp: [], services: [], ideas: [] }
    }

    const cacheKey = getSearchCacheKey(normalizedQuery + (scope ? `:${scope}` : ''))
    const cached = await cacheGet<any>(cacheKey)
    if (cached) return cached

    const ilike = { contains: rawQuery, mode: 'insensitive' as const }

    // Determine which resource types to query based on scope
    const queryAll = !scope || scope === 'all'
    const shouldQuery = (type: string) => queryAll || scope === type

    const [notes, posts, users, tools, models, datasets, videos, skills, mcp, services, ideas] = await Promise.all([
      shouldQuery('notes')
        ? app.prisma.searchProjection.findMany({
            where: {
              sourceType: 'note',
              visibility: 'PUBLIC',
              OR: [{ title: ilike }, { excerpt: ilike }]
            },
            take: 6,
            orderBy: { updatedAt: 'desc' }
          })
        : Promise.resolve([]),

      shouldQuery('posts')
        ? app.prisma.post.findMany({
            where: {
              deletedAt: null,
              visibility: 'PUBLIC',
              reviewStatus: 'approved',  // 先审后发：搜索结果只展示审核通过的帖子
              OR: [{ title: ilike }, { excerpt: ilike }]
            },
            take: 10,
            include: { author: true },
            orderBy: [{ score: 'desc' }, { createdAt: 'desc' }]
          })
        : Promise.resolve([]),

      shouldQuery('users')
        ? app.prisma.user.findMany({
            where: { OR: [{ nickname: ilike }, { username: ilike }, { bio: ilike }] },
            take: 5
          })
        : Promise.resolve([]),

      shouldQuery('tools')
        ? app.prisma.tool.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }, { tagline: ilike }] },
            take: 6
          })
        : Promise.resolve([]),

      shouldQuery('models')
        ? app.prisma.model.findMany({
            where: { OR: [{ displayName: ilike }, { description: ilike }] },
            take: 5
          })
        : Promise.resolve([]),

      shouldQuery('datasets')
        ? app.prisma.dataset.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 5
          })
        : Promise.resolve([]),

      shouldQuery('videos')
        ? app.prisma.video.findMany({
            where: { OR: [{ title: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true },
            orderBy: { viewsCount: 'desc' }
          })
        : Promise.resolve([]),

      shouldQuery('skills')
        ? app.prisma.skill.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true },
            orderBy: { downloadsCount: 'desc' }
          })
        : Promise.resolve([]),

      shouldQuery('mcp')
        ? app.prisma.mcpServer.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true }
          })
        : Promise.resolve([]),

      shouldQuery('services')
        ? app.prisma.service.findMany({
            where: {
              status: 'ACTIVE',
              reviewStatus: 'approved',  // 先审后发：搜索结果只展示审核通过的服务
              OR: [{ title: ilike }, { description: ilike }]
            },
            take: 6,
            include: { author: true },
            orderBy: { ordersCount: 'desc' }
          })
        : Promise.resolve([]),

      shouldQuery('ideas')
        ? app.prisma.idea.findMany({
            where: {
              publishedAt: { not: null },
              OR: [{ name: ilike }, { description: ilike }, { tagline: ilike }]
            },
            take: 8,
            include: { author: true },
            orderBy: [{ score: 'desc' }, { likesCount: 'desc' }]
          })
        : Promise.resolve([])
    ])

    const response = {
      notes: notes.map((note: any) => ({
        id: note.sourceId,
        projectionId: note.id,
        title: note.title,
        excerpt: note.excerpt,
        tags: note.tags,
        visibility: note.visibility?.toLowerCase() || 'public',
        updatedAt: note.updatedAt,
        payload: note.payload
      })),
      posts: posts.map((post: any) => ({
        id: post.id,
        title: post.title,
        excerpt: post.excerpt,
        cover: post.cover,
        tags: post.tags,
        type: post.type.toLowerCase(),
        likes: post.likesCount,
        comments: post.commentsCount,
        views: post.viewsCount,
        collects: post.collectsCount,
        createdAt: post.createdAt,
        author: post.author ? { id: post.author.id, nickname: post.author.nickname, avatar: post.author.avatar } : { id: '', nickname: '' }
      })),
      users: users.map((user: any) => ({
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: user.avatar,
        bio: user.bio,
        level: user.level
      })),
      tools: tools.map((tool: any) => ({
        id: tool.id,
        name: tool.name,
        tagline: tool.tagline,
        description: tool.description,
        category: tool.category,
        pricing: tool.pricing,
        url: tool.url,
        stars: tool.stars,
        tags: tool.tags
      })),
      models: models.map((model: any) => ({
        id: model.id,
        name: model.name,
        displayName: model.displayName,
        description: model.description,
        tags: model.tags,
        license: model.license,
        downloads: model.downloadsCount,
        likes: model.likesCount,
        createdAt: model.createdAt,
        author: { name: '' }
      })),
      datasets: datasets.map((dataset: any) => ({
        id: dataset.id,
        name: dataset.name,
        description: dataset.description,
        tags: dataset.tags,
        size: dataset.size,
        license: dataset.license,
        downloads: dataset.downloadsCount,
        updatedAt: dataset.updatedAt,
        author: { name: '' }
      })),
      videos: videos.map((video: any) => ({
        id: video.id,
        title: video.title,
        description: video.description,
        cover: video.cover,
        duration: video.duration,
        playUrl: video.playUrl,
        tags: video.tags,
        views: video.viewsCount,
        likes: video.likesCount,
        createdAt: video.createdAt,
        author: video.author ? { id: video.author.id, nickname: video.author.nickname, avatar: video.author.avatar } : undefined
      })),
      skills: skills.map((skill: any) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        category: skill.category,
        tags: skill.tags,
        downloads: skill.downloadsCount,
        likes: skill.likesCount,
        createdAt: skill.createdAt,
        author: skill.author ? { id: skill.author.id, nickname: skill.author.nickname } : undefined
      })),
      mcp: mcp.map((server: any) => ({
        id: server.id,
        name: server.name,
        slug: server.slug,
        description: server.description,
        url: server.url,
        capabilities: server.capabilities,
        tags: server.tags,
        status: server.status,
        createdAt: server.createdAt,
        author: server.author ? { id: server.author.id, nickname: server.author.nickname } : undefined
      })),
      services: services.map((service: any) => ({
        id: service.id,
        title: service.title,
        description: service.description,
        category: service.category,
        price: service.price,
        cover: service.cover,
        tags: service.tags,
        rating: service.rating,
        reviewsCount: service.reviewsCount,
        ordersCount: service.ordersCount,
        createdAt: service.createdAt,
        author: service.author ? { id: service.author.id, nickname: service.author.nickname, avatar: service.author.avatar } : undefined
      })),
      ideas: (ideas as any[]).map((idea: any) => ({
        id: idea.id,
        name: idea.name,
        slug: idea.slug,
        tagline: idea.tagline,
        description: idea.description,
        category: idea.category,
        tags: idea.tags,
        status: idea.status,
        sdk: idea.sdk,
        cover: idea.cover,
        icon: idea.icon,
        likes: idea.likesCount,
        views: idea.viewsCount,
        forks: idea.forksCount,
        comments: idea.commentsCount,
        createdAt: idea.createdAt,
        author: idea.author ? { id: idea.author.id, nickname: idea.author.nickname, avatar: idea.author.avatar } : undefined
      }))
    }

    await cacheSet(cacheKey, response, 45)

    // 社区埋点：搜索查询 + 零结果
    const totalResults =
      (response.notes?.length || 0) + (response.posts?.length || 0) + (response.users?.length || 0) +
      (response.tools?.length || 0) + (response.models?.length || 0) + (response.datasets?.length || 0) +
      (response.videos?.length || 0) + (response.skills?.length || 0) + (response.mcp?.length || 0) + (response.services?.length || 0) +
      (response.ideas?.length || 0)
    let userId: string | null = null
    try { await req.jwtVerify(); userId = (req.user as { sub?: string })?.sub || null } catch { /* anon */ }
    void publishTrackEvent({
      eventName: 'search.queried',
      category: 'search',
      userId,
      properties: { query: rawQuery.slice(0, 100), scope: scope || 'all', resultsCount: totalResults },
    })
    if (totalResults === 0) {
      void publishTrackEvent({
        eventName: 'search.no_results',
        category: 'search',
        userId,
        properties: { query: rawQuery.slice(0, 100), scope: scope || 'all' },
      })
    }
    return response
  })

  // -------- Related search suggestions --------
  app.get('/search/suggestions', async (req) => {
    const rawQuery = (((req.query as { q?: string }).q as string | undefined) || '').trim()
    if (rawQuery.length < 2) return { suggestions: [] }

    const cacheKey = `search:suggest:${rawQuery.toLowerCase()}`
    const cached = await cacheGet<{ suggestions: string[] }>(cacheKey)
    if (cached) return cached

    // Get related tags from posts that match the query
    const ilike = { contains: rawQuery, mode: 'insensitive' as const }
    const matchingPosts = await app.prisma.post.findMany({
      where: {
        deletedAt: null,
        visibility: 'PUBLIC',
        OR: [{ title: ilike }, { excerpt: ilike }]
      },
      select: { tags: true, title: true },
      take: 20
    })

    // Extract unique tags and titles as suggestions
    const tagSet = new Set<string>()
    const titleSuggestions: string[] = []
    for (const post of matchingPosts) {
      for (const tag of post.tags) {
        tagSet.add(tag)
      }
      if (post.title.toLowerCase().includes(rawQuery.toLowerCase()) && titleSuggestions.length < 5) {
        titleSuggestions.push(post.title)
      }
    }

    const suggestions = [
      ...Array.from(tagSet).slice(0, 8),
      ...titleSuggestions
    ].slice(0, 10)

    const response = { suggestions }
    await cacheSet(cacheKey, response, 120)
    return response
  })
}
