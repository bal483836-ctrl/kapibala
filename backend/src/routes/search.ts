import type { FastifyInstance } from 'fastify'
import { cacheGet, cacheSet } from '../db/redis.js'
import { getSearchCacheKey, normalizeSearchQuery } from '../lib/hot-path.js'

export function registerSearchRoutes(app: FastifyInstance) {
  app.get('/search', async (req) => {
    const rawQuery = (((req.query as { q?: string }).q as string | undefined) || '').trim()
    const normalizedQuery = normalizeSearchQuery(rawQuery)

    if (normalizedQuery.length < 2) {
      return { notes: [], posts: [], users: [], tools: [], models: [], datasets: [] }
    }

    const cacheKey = getSearchCacheKey(normalizedQuery)
    const cached = await cacheGet<{
      notes: any[]
      posts: any[]
      users: any[]
      tools: any[]
      models: any[]
      datasets: any[]
    }>(cacheKey)
    if (cached) return cached

    const ilike = { contains: rawQuery, mode: 'insensitive' as const }
    const [notes, posts, users, tools, models, datasets] = await Promise.all([
      app.prisma.searchProjection.findMany({
        where: {
          sourceType: 'note',
          visibility: 'PUBLIC',
          OR: [{ title: ilike }, { excerpt: ilike }]
        },
        take: 6,
        orderBy: { updatedAt: 'desc' }
      }),
      app.prisma.post.findMany({
        where: {
          deletedAt: null,
          visibility: 'PUBLIC',
          OR: [{ title: ilike }, { excerpt: ilike }]
        },
        take: 6,
        include: { author: true }
      }),
      app.prisma.user.findMany({
        where: { OR: [{ nickname: ilike }, { username: ilike }, { bio: ilike }] },
        take: 5
      }),
      app.prisma.tool.findMany({
        where: { OR: [{ name: ilike }, { description: ilike }, { tagline: ilike }] },
        take: 6
      }),
      app.prisma.model.findMany({
        where: { OR: [{ displayName: ilike }, { description: ilike }] },
        take: 5
      }),
      app.prisma.dataset.findMany({
        where: { OR: [{ name: ilike }, { description: ilike }] },
        take: 5
      })
    ])

    const response = {
      notes: notes.map((note: (typeof notes)[number]) => ({
        id: note.sourceId,
        projectionId: note.id,
        title: note.title,
        excerpt: note.excerpt,
        tags: note.tags,
        visibility: note.visibility?.toLowerCase() || 'public',
        updatedAt: note.updatedAt,
        payload: note.payload
      })),
      posts: posts.map((post: (typeof posts)[number]) => ({
        id: post.id,
        title: post.title,
        excerpt: post.excerpt,
        tags: post.tags,
        type: post.type.toLowerCase(),
        likes: post.likesCount,
        comments: post.commentsCount,
        views: post.viewsCount,
        collects: post.collectsCount,
        createdAt: post.createdAt,
        author: post.author ? { id: post.author.id, nickname: post.author.nickname } : { id: '', nickname: '' }
      })),
      users: users.map((user: (typeof users)[number]) => ({
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: user.avatar,
        bio: user.bio,
        level: user.level
      })),
      tools: tools.map((tool: (typeof tools)[number]) => ({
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
      models: models.map((model: (typeof models)[number]) => ({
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
      datasets: datasets.map((dataset: (typeof datasets)[number]) => ({
        id: dataset.id,
        name: dataset.name,
        description: dataset.description,
        tags: dataset.tags,
        size: dataset.size,
        license: dataset.license,
        downloads: dataset.downloadsCount,
        updatedAt: dataset.updatedAt,
        author: { name: '' }
      }))
    }

    await cacheSet(cacheKey, response, 45)
    return response
  })
}
