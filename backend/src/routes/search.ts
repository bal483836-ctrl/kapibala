import type { FastifyInstance } from 'fastify'
import { cacheGet, cacheSet } from '../db/redis.js'
import { getSearchCacheKey, normalizeSearchQuery } from '../lib/hot-path.js'
import { publishTrackEvent } from '../services/community-events.js'

// Minimum trigram similarity threshold for fuzzy matching
const TRGM_THRESHOLD = 0.1

/**
 * Build a hybrid search query fragment for raw SQL.
 * Combines:
 *  1. tsvector full-text (plainto_tsquery 'simple' config — works for CJK tokenized by char)
 *  2. pg_trgm trigram similarity (great for Chinese partial matches)
 *  3. ILIKE fallback (ensures no regressions when tsvector is empty)
 *
 * Returns ts_rank score + trigram similarity as a combined float.
 */
function buildHybridWhere(column: string, vectorCol: string, q: string) {
  // Used in template literal SQL — values bound separately as Prisma parameters
  return { column, vectorCol, q }
}

export function registerSearchRoutes(app: FastifyInstance) {
  // -------- Main search --------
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

    // Hybrid full-text search for SearchProjection (notes)
    const notesPromise = shouldQuery('notes')
      ? app.prisma.$queryRaw<any[]>`
          SELECT
            id, "sourceId", "sourceType", title, excerpt, tags, visibility, payload, "updatedAt",
            (
              ts_rank("searchVector", plainto_tsquery('simple', ${rawQuery})) * 3.0
              + similarity(title, ${rawQuery})
            ) AS _score
          FROM "SearchProjection"
          WHERE
            "sourceType" = 'note'
            AND visibility = 'PUBLIC'
            AND (
              "searchVector" @@ plainto_tsquery('simple', ${rawQuery})
              OR similarity(title, ${rawQuery}) > ${TRGM_THRESHOLD}
              OR title ILIKE ${'%' + rawQuery + '%'}
              OR excerpt ILIKE ${'%' + rawQuery + '%'}
            )
          ORDER BY _score DESC, "updatedAt" DESC
          LIMIT 6
        `
      : Promise.resolve([])

    // Hybrid full-text search for Posts
    const postsPromise = shouldQuery('posts')
      ? app.prisma.$queryRaw<any[]>`
          SELECT
            p.id, p.title, p.excerpt, p.cover, p.tags, p.type,
            p."likesCount", p."commentsCount", p."viewsCount", p."collectsCount",
            p."createdAt", p.score,
            u.id AS "authorId", u.nickname AS "authorNickname", u.avatar AS "authorAvatar",
            (
              ts_rank(p."searchVector", plainto_tsquery('simple', ${rawQuery})) * 3.0
              + similarity(p.title, ${rawQuery})
            ) AS _score
          FROM "Post" p
          LEFT JOIN "User" u ON u.id = p."authorId"
          WHERE
            p."deletedAt" IS NULL
            AND p.visibility = 'PUBLIC'
            AND p."reviewStatus" = 'approved'
            AND (
              p."searchVector" @@ plainto_tsquery('simple', ${rawQuery})
              OR similarity(p.title, ${rawQuery}) > ${TRGM_THRESHOLD}
              OR p.title ILIKE ${'%' + rawQuery + '%'}
              OR p.excerpt ILIKE ${'%' + rawQuery + '%'}
            )
          ORDER BY _score DESC, p.score DESC, p."createdAt" DESC
          LIMIT 10
        `
      : Promise.resolve([])

    // Remaining resource types keep ILIKE (no tsvector on those tables yet)
    const [notes, posts, users, tools, models, datasets, videos, skills, mcp, services, ideas] = await Promise.all([
      notesPromise,
      postsPromise,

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
              reviewStatus: 'approved',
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
  app.get('/search/suggestions', async (req) => {
    const rawQuery = (((req.query as { q?: string }).q as string | undefined) || '').trim()
    if (rawQuery.length < 2) return { suggestions: [] }

    const cacheKey = `search:suggest:${rawQuery.toLowerCase()}`
    const cached = await cacheGet<{ suggestions: string[] }>(cacheKey)
    if (cached) return cached

    // Use tsvector + trigram for intelligent suggestions
    const [postSuggestions, tagSuggestions] = await Promise.all([
      app.prisma.$queryRaw<{ title: string; _score: number }[]>`
        SELECT title,
          (
            ts_rank("searchVector", plainto_tsquery('simple', ${rawQuery})) * 2.0
            + similarity(title, ${rawQuery})
          ) AS _score
        FROM "Post"
        WHERE
          "deletedAt" IS NULL
          AND visibility = 'PUBLIC'
          AND (
            "searchVector" @@ plainto_tsquery('simple', ${rawQuery})
            OR similarity(title, ${rawQuery}) > ${TRGM_THRESHOLD}
            OR title ILIKE ${'%' + rawQuery + '%'}
          )
        ORDER BY _score DESC
        LIMIT 6
      `,
      // Extract popular tags from matching posts
      app.prisma.$queryRaw<{ tag: string; cnt: bigint }[]>`
        SELECT t.tag, COUNT(*) AS cnt
        FROM "Post" p
        CROSS JOIN LATERAL unnest(p.tags) AS t(tag)
        WHERE
          p."deletedAt" IS NULL
          AND p.visibility = 'PUBLIC'
          AND (
            p."searchVector" @@ plainto_tsquery('simple', ${rawQuery})
            OR similarity(p.title, ${rawQuery}) > ${TRGM_THRESHOLD}
            OR p.title ILIKE ${'%' + rawQuery + '%'}
          )
          AND t.tag ILIKE ${'%' + rawQuery + '%'}
        GROUP BY t.tag
        ORDER BY cnt DESC
        LIMIT 6
      `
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
  app.get('/search/trending', async () => {
    const cacheKey = 'search:trending:v1'
    const cached = await cacheGet<{ queries: string[] }>(cacheKey)
    if (cached) return cached

    // Top clicked queries from last 7 days
    const rows = await app.prisma.$queryRaw<{ query: string; cnt: bigint }[]>`
      SELECT query, COUNT(*) AS cnt
      FROM "SearchClick"
      WHERE "createdAt" > NOW() - INTERVAL '7 days'
      GROUP BY query
      ORDER BY cnt DESC
      LIMIT 10
    `

    const response = { queries: rows.map((r) => r.query) }
    await cacheSet(cacheKey, response, 300)
    return response
  })
}
