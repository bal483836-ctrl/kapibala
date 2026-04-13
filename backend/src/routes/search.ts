import type { FastifyInstance } from 'fastify'

export function registerSearchRoutes(app: FastifyInstance) {
  app.get('/search', async (req) => {
    const q = ((req.query as any).q as string || '').trim()
    if (!q) return { posts: [], users: [], tools: [], models: [], datasets: [] }

    const ilike = { contains: q, mode: 'insensitive' as const }
    const [posts, users, tools, models, datasets] = await Promise.all([
      app.prisma.post.findMany({
        where: {
          deletedAt: null, visibility: 'PUBLIC',
          OR: [{ title: ilike }, { excerpt: ilike }]
        },
        take: 6, include: { author: true }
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

    return {
      posts: posts.map((p) => ({
        id: p.id, title: p.title, excerpt: p.excerpt, tags: p.tags,
        type: p.type.toLowerCase(), likes: p.likesCount, comments: p.commentsCount,
        views: p.viewsCount, collects: p.collectsCount, createdAt: p.createdAt,
        author: p.author ? { id: p.author.id, nickname: p.author.nickname } : { id: '', nickname: '' }
      })),
      users: users.map((u) => ({
        id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar,
        bio: u.bio, level: u.level
      })),
      tools: tools.map((t) => ({
        id: t.id, name: t.name, tagline: t.tagline, description: t.description,
        category: t.category, pricing: t.pricing, url: t.url, stars: t.stars,
        tags: t.tags
      })),
      models: models.map((m) => ({
        id: m.id, name: m.name, displayName: m.displayName, description: m.description,
        tags: m.tags, license: m.license, downloads: m.downloadsCount, likes: m.likesCount,
        createdAt: m.createdAt, author: { name: '' }
      })),
      datasets: datasets.map((d) => ({
        id: d.id, name: d.name, description: d.description, tags: d.tags,
        size: d.size, license: d.license, downloads: d.downloadsCount, updatedAt: d.updatedAt,
        author: { name: '' }
      }))
    }
  })
}
