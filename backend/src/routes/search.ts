/**
 * 搜索路由模块
 * 模块职责：全站搜索、搜索建议、点击回流与热门搜索词
 * 主要端点分类：
 *   - 搜索：/search
 *   - 建议：/search/suggestions
 *   - 点击埋点：/search/click
 *   - 热门：/search/trending
 * 涉及表/服务：SearchProjection、SearchClick；缓存与埋点服务
 */
import type { FastifyInstance } from 'fastify'
import { cacheGet, cacheSet } from '../db/redis.js'
import { getSearchCacheKey, normalizeSearchQuery } from '../lib/hot-path.js'
import { publishTrackEvent } from '../services/community-events.js'

// 中文摘要：基于关键词出现位置给候选结果打分用于排序
function keywordScore(query: string, title?: string | null, excerpt?: string | null, tags?: string[] | null) {
  const q = query.trim().toLowerCase()
  if (!q) return 0

  const normalizedTitle = String(title || '').toLowerCase()
  const normalizedExcerpt = String(excerpt || '').toLowerCase()
  const normalizedTags = (tags || []).map((tag) => String(tag).toLowerCase())

  let score = 0
  if (normalizedTitle === q) score += 8
  if (normalizedTitle.startsWith(q)) score += 5
  if (normalizedTitle.includes(q)) score += 3
  if (normalizedExcerpt.includes(q)) score += 1
  if (normalizedTags.some((tag) => tag === q)) score += 3
  if (normalizedTags.some((tag) => tag.includes(q))) score += 1
  return score
}

export function registerSearchRoutes(app: FastifyInstance) {
  // -------- Main search --------
  // 中文摘要：执行全站搜索并返回分组结果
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
    const queryAll = !scope || scope === 'all'
    const shouldQuery = (type: string) => queryAll || scope === type

    const fallbackNotes = async () => {
      const rows = await app.prisma.searchProjection.findMany({
        where: {
          sourceType: 'note',
          visibility: 'PUBLIC',
          OR: [
            { title: ilike },
            { excerpt: ilike },
            { tags: { has: rawQuery } }
          ]
        },
        take: 6,
        orderBy: { updatedAt: 'desc' }
      })

      return rows
        .map((note) => ({
          ...note,
          _score: keywordScore(rawQuery, note.title, note.excerpt, note.tags)
        }))
        .sort((a, b) => b._score - a._score || +b.updatedAt - +a.updatedAt)
    }

    const fallbackPosts = async () => {
      const rows = await app.prisma.post.findMany({
        where: {
          deletedAt: null,
          visibility: 'PUBLIC',
          reviewStatus: 'approved',
          OR: [
            { title: ilike },
            { excerpt: ilike },
            { tags: { has: rawQuery } }
          ]
        },
        take: 10,
        include: {
          author: { select: { id: true, nickname: true, avatar: true } }
        },
        orderBy: [{ score: 'desc' }, { createdAt: 'desc' }]
      })

      return rows
        .map((post) => ({
          id: post.id,
          title: post.title,
          excerpt: post.excerpt,
          cover: post.cover,
          tags: post.tags,
          type: post.type,
          likesCount: post.likesCount,
          commentsCount: post.commentsCount,
          viewsCount: post.viewsCount,
          collectsCount: post.collectsCount,
          createdAt: post.createdAt,
          score: post.score,
          authorId: post.author?.id,
          authorNickname: post.author?.nickname,
          authorAvatar: post.author?.avatar,
          _score: keywordScore(rawQuery, post.title, post.excerpt, post.tags)
        }))
        .sort((a, b) => b._score - a._score || b.score - a.score || +b.createdAt - +a.createdAt)
    }

    const safePart = async <T>(context: string, run: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await run()
      } catch (error) {
        app.log.warn({ err: error, context }, 'search part failed, returning empty result set')
        return []
      }
    }

    // Use Prisma-only search by default. The previous PostgreSQL tsvector/trigram SQL can leave
    // TiDB/PostgreSQL-compatible connections in an aborted transaction state and surface as 503.
    const notesPromise = shouldQuery('notes') ? safePart('search.notes', fallbackNotes) : Promise.resolve([])
    const postsPromise = shouldQuery('posts') ? safePart('search.posts', fallbackPosts) : Promise.resolve([])

    // Each resource partition is isolated so a stale optional table/column cannot fail the whole search UI.
    const [notes, posts, users, tools, models, datasets, videos, skills, mcp, services, ideas] = await Promise.all([
      notesPromise,
      postsPromise,

      shouldQuery('users')
        ? safePart('search.users', () => app.prisma.user.findMany({
            where: { OR: [{ nickname: ilike }, { username: ilike }, { bio: ilike }] },
            take: 5
          }))
        : Promise.resolve([]),

      shouldQuery('tools')
        ? safePart('search.tools', () => app.prisma.tool.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }, { tagline: ilike }] },
            take: 6
          }))
        : Promise.resolve([]),

      shouldQuery('models')
        ? safePart('search.models', () => app.prisma.model.findMany({
            where: { OR: [{ displayName: ilike }, { description: ilike }] },
            take: 5
          }))
        : Promise.resolve([]),

      shouldQuery('datasets')
        ? safePart('search.datasets', () => app.prisma.dataset.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 5
          }))
        : Promise.resolve([]),

      shouldQuery('videos')
        ? safePart('search.videos', () => app.prisma.video.findMany({
            where: { OR: [{ title: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true },
            orderBy: { viewsCount: 'desc' }
          }))
        : Promise.resolve([]),

      shouldQuery('skills')
        ? safePart('search.skills', () => app.prisma.skill.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true },
            orderBy: { downloadsCount: 'desc' }
          }))
        : Promise.resolve([]),

      shouldQuery('mcp')
        ? safePart('search.mcp', () => app.prisma.mcpServer.findMany({
            where: { OR: [{ name: ilike }, { description: ilike }] },
            take: 6,
            include: { author: true }
          }))
        : Promise.resolve([]),

      shouldQuery('services')
        ? safePart('search.services', () => app.prisma.service.findMany({
            where: {
              status: 'ACTIVE',
              reviewStatus: 'approved',
              OR: [{ title: ilike }, { description: ilike }]
            },
            take: 6,
            include: { author: true },
            orderBy: { ordersCount: 'desc' }
          }))
        : Promise.resolve([]),

      shouldQuery('ideas')
        ? safePart('search.ideas', () => app.prisma.idea.findMany({
            where: {
              publishedAt: { not: null },
              OR: [{ name: ilike }, { description: ilike }, { tagline: ilike }]
            },
            take: 8,
            select: {
              id: true,
              name: true,
              slug: true,
              tagline: true,
              description: true,
              category: true,
              tags: true,
              status: true,
              sdk: true,
              cover: true,
              icon: true,
              likesCount: true,
              viewsCount: true,
              forksCount: true,
              commentsCount: true,
              createdAt: true,
              author: { select: { id: true, nickname: true, avatar: true } }
            },
            orderBy: [{ likesCount: 'desc' }, { viewsCount: 'desc' }, { createdAt: 'desc' }]
          }))
        : Promise.resolve([])
    ])

    const response = {
      notes: (notes as any[]).map((note) => ({
        id: note.sourceId,
        projectionId: note.id,
        title: note.title,
        excerpt: note.excerpt,
        tags: note.tags,
        visibility: note.visibility?.toLowerCase() || 'public',
        updatedAt: note.updatedAt,
        payload: note.payload,
        _score: parseFloat(note._score) || 0
      })),
      posts: (posts as any[]).map((post) => ({
        id: post.id,
        title: post.title,
        excerpt: post.excerpt,
        cover: post.cover,
        tags: post.tags,
        type: post.type?.toLowerCase?.() || post.type,
        likes: post.likesCount,
        comments: post.commentsCount,
        views: post.viewsCount,
        collects: post.collectsCount,
        createdAt: post.createdAt,
        _score: parseFloat(post._score) || 0,
        author: post.authorId
          ? { id: post.authorId, nickname: post.authorNickname, avatar: post.authorAvatar }
          : { id: '', nickname: '' }
      })),
      users: (users as any[]).map((user) => ({
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: user.avatar,
        bio: user.bio,
        level: user.level
      })),
      tools: (tools as any[]).map((tool) => ({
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
      models: (models as any[]).map((model) => ({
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
      datasets: (datasets as any[]).map((dataset) => ({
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
      videos: (videos as any[]).map((video) => ({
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
      skills: (skills as any[]).map((skill) => ({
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
      mcp: (mcp as any[]).map((server) => ({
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
      services: (services as any[]).map((service) => ({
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
      ideas: (ideas as any[]).map((idea) => ({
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

    const totalResults =
      response.notes.length + response.posts.length + response.users.length +
      response.tools.length + response.models.length + response.datasets.length +
      response.videos.length + response.skills.length + response.mcp.length +
      response.services.length + response.ideas.length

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

  // -------- Search suggestions (search-as-you-type) --------
  // 中文摘要：根据输入前缀返回搜索建议词
  app.get('/search/suggestions', async (req) => {
    const rawQuery = (((req.query as { q?: string }).q as string | undefined) || '').trim()
    if (rawQuery.length < 2) return { suggestions: [] }

    const cacheKey = `search:suggest:${rawQuery.toLowerCase()}`
    const cached = await cacheGet<{ suggestions: string[] }>(cacheKey)
    if (cached) return cached

    const ilike = { contains: rawQuery, mode: 'insensitive' as const }

    const fallbackSuggestionPosts = async () => {
      const rows = await app.prisma.post.findMany({
        where: {
          deletedAt: null,
          visibility: 'PUBLIC',
          OR: [
            { title: ilike },
            { excerpt: ilike },
            { tags: { has: rawQuery } }
          ]
        },
        select: { title: true, tags: true },
        orderBy: { createdAt: 'desc' },
        take: 20
      })

      return rows
        .map((row) => ({ title: row.title, _score: keywordScore(rawQuery, row.title, null, row.tags) }))
        .sort((a, b) => b._score - a._score)
        .slice(0, 6)
    }

    const fallbackSuggestionTags = async () => {
      const rows = await app.prisma.post.findMany({
        where: {
          deletedAt: null,
          visibility: 'PUBLIC',
          tags: { has: rawQuery }
        },
        select: { tags: true },
        orderBy: { createdAt: 'desc' },
        take: 50
      })

      const counts = new Map<string, number>()
      for (const row of rows) {
        for (const tag of row.tags || []) {
          if (tag.toLowerCase().includes(rawQuery.toLowerCase())) {
            counts.set(tag, (counts.get(tag) || 0) + 1)
          }
        }
      }

      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([tag, cnt]) => ({ tag, cnt: BigInt(cnt) }))
    }

    // Use Prisma-only suggestions to avoid PostgreSQL-specific SQL on TiDB-compatible deployments.
    const [postSuggestions, tagSuggestions] = await Promise.all([
      fallbackSuggestionPosts(),
      fallbackSuggestionTags()
    ])

    const seen = new Set<string>()
    const suggestions: string[] = []

    // Tags first (short, high-signal)
    for (const { tag } of tagSuggestions) {
      if (!seen.has(tag) && suggestions.length < 5) {
        seen.add(tag)
        suggestions.push(tag)
      }
    }
    // Then title completions
    for (const { title } of postSuggestions) {
      if (!seen.has(title) && suggestions.length < 10) {
        seen.add(title)
        suggestions.push(title)
      }
    }

    const response = { suggestions }
    await cacheSet(cacheKey, response, 60)
    return response
  })

  // -------- Click tracking --------
  // 中文摘要：记录搜索结果点击事件用于召回优化
  app.post('/search/click', async (req) => {
    const body = req.body as {
      query?: string
      resultType?: string
      resultId?: string
      position?: number
      sessionId?: string
    }

    if (!body?.query || !body?.resultType || !body?.resultId) {
      return { ok: false }
    }

    let userId: string | null = null
    try { await req.jwtVerify(); userId = (req.user as { sub?: string })?.sub || null } catch { /* anon */ }

    // Fire-and-forget: don't let click tracking block the response
    void app.prisma.searchClick.create({
      data: {
        id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        query: body.query.slice(0, 200),
        resultType: body.resultType,
        resultId: body.resultId,
        position: body.position ?? null,
        userId,
        sessionId: body.sessionId ?? null,
      }
    }).catch(() => { /* non-critical */ })

    void publishTrackEvent({
      eventName: 'search.clicked',
      category: 'search',
      userId,
      properties: {
        query: body.query.slice(0, 100),
        resultType: body.resultType,
        resultId: body.resultId,
        position: body.position,
      },
    })

    return { ok: true }
  })

  // -------- Popular searches (trending queries) --------
  // 中文摘要：返回近期热门搜索词
  app.get('/search/trending', async () => {
    const cacheKey = 'search:trending:v1'
    const cached = await cacheGet<{ queries: string[] }>(cacheKey)
    if (cached) return cached

    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const rows = await app.prisma.searchClick.groupBy({
      by: ['query'],
      where: { createdAt: { gt: since } },
      _count: { query: true },
      orderBy: { _count: { query: 'desc' } },
      take: 10
    })

    const response = { queries: rows.map((r) => r.query) }
    await cacheSet(cacheKey, response, 300)
    return response
  })
}
