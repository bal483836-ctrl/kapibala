import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

function paginated(q: any) {
  return {
    page: Math.max(1, Number(q.page || 1)),
    pageSize: Math.min(50, Math.max(1, Number(q.pageSize || 20))),
    kw: (q.q as string | undefined)?.trim() || undefined,
    tag: (q.tag as string | undefined) || undefined
  }
}

export function registerResourceRoutes(app: FastifyInstance) {
  // ---------- Models ----------
  app.get('/models', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    if (q.tag) where.tags = { has: q.tag }
    if (q.kw) where.OR = [{ displayName: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.model.count({ where }),
      app.prisma.model.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { author: true }, orderBy: { createdAt: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items: items.map((m) => ({
        id: m.id, name: m.name, displayName: m.displayName, description: m.description,
        parameters: m.parameters, context: m.context, license: m.license, repoUrl: m.repoUrl,
        modality: m.modality, tags: m.tags, downloads: m.downloadsCount, likes: m.likesCount,
        createdAt: m.createdAt,
        author: m.author ? { id: m.author.id, name: m.author.nickname, nickname: m.author.nickname, avatar: m.author.avatar } : undefined
      }))
    }
  })

  app.get('/models/:id', async (req) => {
    const id = (req.params as any).id as string
    const m = await app.prisma.model.findUnique({ where: { id }, include: { author: true } })
    if (!m) throw app.httpErrors.notFound()
    return {
      id: m.id, name: m.name, displayName: m.displayName, description: m.description,
      parameters: m.parameters, context: m.context, license: m.license, repoUrl: m.repoUrl,
      modality: m.modality, tags: m.tags, downloads: m.downloadsCount, likes: m.likesCount,
      files: m.files, benchmarks: m.benchmarks,
      author: m.author ? { id: m.author.id, nickname: m.author.nickname, avatar: m.author.avatar } : undefined,
      createdAt: m.createdAt
    }
  })

  app.post('/models/:id/download', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as any).id as string
    await app.prisma.model.update({ where: { id }, data: { downloadsCount: { increment: 1 } } })
    return { url: `/uploads/models/${id}.tar.gz` }
  })

  // ---------- Datasets ----------
  app.get('/datasets', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    if (q.kw) where.OR = [{ name: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.dataset.count({ where }),
      app.prisma.dataset.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { author: true }, orderBy: { createdAt: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items: items.map((d) => ({
        id: d.id, name: d.name, description: d.description, size: d.size, rows: d.rows,
        format: d.format, license: d.license, tags: d.tags, downloads: d.downloadsCount,
        updatedAt: d.updatedAt,
        author: d.author ? { name: d.author.nickname, avatar: d.author.avatar } : undefined
      }))
    }
  })

  app.get('/datasets/:id', async (req) => {
    const id = (req.params as any).id as string
    const d = await app.prisma.dataset.findUnique({ where: { id }, include: { author: true } })
    if (!d) throw app.httpErrors.notFound()
    return d
  })

  // ---------- Tools ----------
  app.get('/tools/categories', async () => {
    const rows = await app.prisma.$queryRaw<Array<{ category: string; count: bigint }>>`
      SELECT category, COUNT(*)::bigint AS count FROM "Tool" GROUP BY category ORDER BY count DESC
    `.catch(() => [])
    return rows.map((r) => ({ key: r.category, name: r.category, count: Number(r.count) }))
  })
  app.get('/tools', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    const params = req.query as any
    if (params.category && params.category !== 'all') where.category = params.category
    if (params.pricing && params.pricing !== 'all') where.pricing = params.pricing
    if (q.kw) where.OR = [{ name: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.tool.count({ where }),
      app.prisma.tool.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, orderBy: { stars: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items: items.map((t) => ({
        id: t.id, name: t.name, slug: t.slug, tagline: t.tagline, description: t.description,
        category: t.category, pricing: t.pricing, url: t.url, stars: t.stars,
        reviews: t.reviewsCount, tags: t.tags, cover: t.cover, icon: t.icon
      }))
    }
  })
  app.get('/tools/:id', async (req) => {
    const id = (req.params as any).id as string
    const t = await app.prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] } })
    if (!t) throw app.httpErrors.notFound()
    return t
  })

  // ---------- Skills ----------
  app.get('/skills', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    if (q.kw) where.OR = [{ name: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.skill.count({ where }),
      app.prisma.skill.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { author: true }, orderBy: { createdAt: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items: items.map((s) => ({
        id: s.id, name: s.name, description: s.description, category: s.category, tags: s.tags,
        prompt: s.prompt, examples: s.examples, downloads: s.downloadsCount, likes: s.likesCount,
        author: s.author ? { name: s.author.nickname } : undefined
      }))
    }
  })
  app.get('/skills/:id', async (req) => {
    const id = (req.params as any).id as string
    const s = await app.prisma.skill.findUnique({ where: { id }, include: { author: true } })
    if (!s) throw app.httpErrors.notFound()
    return s
  })

  // ---------- MCP Servers ----------
  app.get('/mcp', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    if (q.kw) where.OR = [{ name: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.mcpServer.count({ where }),
      app.prisma.mcpServer.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, orderBy: { createdAt: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items
    }
  })
  app.get('/mcp/:id', async (req) => {
    const id = (req.params as any).id as string
    const m = await app.prisma.mcpServer.findFirst({ where: { OR: [{ id }, { slug: id }] } })
    if (!m) throw app.httpErrors.notFound()
    return m
  })

  // ---------- Videos ----------
  app.get('/videos', async (req) => {
    const q = paginated(req.query as any)
    const where: any = {}
    if (q.kw) where.OR = [{ title: { contains: q.kw, mode: 'insensitive' } }, { description: { contains: q.kw, mode: 'insensitive' } }]
    const [total, items] = await Promise.all([
      app.prisma.video.count({ where }),
      app.prisma.video.findMany({ where, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { author: true }, orderBy: { publishedAt: 'desc' } })
    ])
    return {
      total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total,
      items: items.map((v) => ({
        id: v.id, title: v.title, description: v.description, cover: v.cover, duration: v.duration,
        playUrl: v.playUrl, tags: v.tags, views: v.viewsCount, likes: v.likesCount,
        publishedAt: v.publishedAt || v.createdAt,
        author: v.author ? { name: v.author.nickname, nickname: v.author.nickname, avatar: v.author.avatar } : undefined
      }))
    }
  })
  app.get('/videos/:id', async (req) => {
    const id = (req.params as any).id as string
    const v = await app.prisma.video.findUnique({ where: { id }, include: { author: true } })
    if (!v) throw app.httpErrors.notFound()
    app.prisma.video.update({ where: { id }, data: { viewsCount: { increment: 1 } } }).catch(() => undefined)
    return v
  })
}
