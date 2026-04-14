import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

function paginated(q: Record<string, unknown>) {
  return {
    page: Math.max(1, Number(q.page || 1)),
    pageSize: Math.min(50, Math.max(1, Number(q.pageSize || 20))),
    kw: (q.q as string | undefined)?.trim() || undefined,
    tag: (q.tag as string | undefined) || undefined
  }
}

export function registerResourceRoutes(app: FastifyInstance) {
  app.get('/models', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    if (q.tag) where.tags = { has: q.tag }
    if (q.kw) {
      where.OR = [
        { displayName: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.model.count({ where }),
      app.prisma.model.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true },
        orderBy: { createdAt: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((model: (typeof items)[number]) => ({
        id: model.id,
        name: model.name,
        displayName: model.displayName,
        description: model.description,
        parameters: model.parameters,
        context: model.context,
        license: model.license,
        repoUrl: model.repoUrl,
        modality: model.modality,
        tags: model.tags,
        downloads: model.downloadsCount,
        likes: model.likesCount,
        createdAt: model.createdAt,
        author: model.author
          ? { id: model.author.id, name: model.author.nickname, nickname: model.author.nickname, avatar: model.author.avatar }
          : undefined
      }))
    }
  })

  app.get('/models/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const model = await app.prisma.model.findUnique({ where: { id }, include: { author: true } })
    if (!model) throw app.httpErrors.notFound()

    return {
      id: model.id,
      name: model.name,
      displayName: model.displayName,
      description: model.description,
      parameters: model.parameters,
      context: model.context,
      license: model.license,
      repoUrl: model.repoUrl,
      modality: model.modality,
      tags: model.tags,
      downloads: model.downloadsCount,
      likes: model.likesCount,
      files: model.files,
      benchmarks: model.benchmarks,
      author: model.author ? { id: model.author.id, nickname: model.author.nickname, avatar: model.author.avatar } : undefined,
      createdAt: model.createdAt
    }
  })

  app.post('/models/:id/download', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    await app.prisma.model.update({ where: { id }, data: { downloadsCount: { increment: 1 } } })
    return { url: `/uploads/models/${id}.tar.gz` }
  })

  app.get('/datasets', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    if (q.kw) {
      where.OR = [
        { name: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.dataset.count({ where }),
      app.prisma.dataset.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true },
        orderBy: { createdAt: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((dataset: (typeof items)[number]) => ({
        id: dataset.id,
        name: dataset.name,
        description: dataset.description,
        size: dataset.size,
        rows: dataset.rows,
        format: dataset.format,
        license: dataset.license,
        tags: dataset.tags,
        downloads: dataset.downloadsCount,
        updatedAt: dataset.updatedAt,
        author: dataset.author ? { name: dataset.author.nickname, avatar: dataset.author.avatar } : undefined
      }))
    }
  })

  app.get('/datasets/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const dataset = await app.prisma.dataset.findUnique({ where: { id }, include: { author: true } })
    if (!dataset) throw app.httpErrors.notFound()
    return dataset
  })

  app.get('/tools/categories', async () => {
    const rows = await app.prisma
      .$queryRaw<Array<{ category: string; count: bigint }>>`
        SELECT category, COUNT(*)::bigint AS count FROM "Tool" GROUP BY category ORDER BY count DESC
      `
      .catch(() => [])
    return rows.map((row: (typeof rows)[number]) => ({ key: row.category, name: row.category, count: Number(row.count) }))
  })

  app.get('/tools', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    const params = req.query as Record<string, unknown>
    if (params.category && params.category !== 'all') where.category = params.category
    if (params.pricing && params.pricing !== 'all') where.pricing = params.pricing
    if (q.kw) {
      where.OR = [
        { name: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.tool.count({ where }),
      app.prisma.tool.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        orderBy: { stars: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((tool: (typeof items)[number]) => ({
        id: tool.id,
        name: tool.name,
        slug: tool.slug,
        tagline: tool.tagline,
        description: tool.description,
        category: tool.category,
        pricing: tool.pricing,
        url: tool.url,
        stars: tool.stars,
        reviews: tool.reviewsCount,
        tags: tool.tags,
        cover: tool.cover,
        icon: tool.icon
      }))
    }
  })

  app.get('/tools/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const tool = await app.prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] } })
    if (!tool) throw app.httpErrors.notFound()
    return tool
  })

  app.get('/skills', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    if (q.kw) {
      where.OR = [
        { name: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.skill.count({ where }),
      app.prisma.skill.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true },
        orderBy: { createdAt: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((skill: (typeof items)[number]) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        category: skill.category,
        tags: skill.tags,
        prompt: skill.prompt,
        examples: skill.examples,
        downloads: skill.downloadsCount,
        likes: skill.likesCount,
        author: skill.author ? { name: skill.author.nickname } : undefined
      }))
    }
  })

  app.get('/skills/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const skill = await app.prisma.skill.findUnique({ where: { id }, include: { author: true } })
    if (!skill) throw app.httpErrors.notFound()
    return skill
  })

  app.get('/mcp', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    if (q.kw) {
      where.OR = [
        { name: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.mcpServer.count({ where }),
      app.prisma.mcpServer.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        orderBy: { createdAt: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items
    }
  })

  app.get('/mcp/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const server = await app.prisma.mcpServer.findFirst({ where: { OR: [{ id }, { slug: id }] } })
    if (!server) throw app.httpErrors.notFound()
    return server
  })

  app.get('/videos', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    if (q.kw) {
      where.OR = [
        { title: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } }
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.video.count({ where }),
      app.prisma.video.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true },
        orderBy: { publishedAt: 'desc' }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((video: (typeof items)[number]) => ({
        id: video.id,
        title: video.title,
        description: video.description,
        cover: video.cover,
        duration: video.duration,
        playUrl: video.playUrl,
        tags: video.tags,
        views: video.viewsCount,
        likes: video.likesCount,
        publishedAt: video.publishedAt || video.createdAt,
        author: video.author
          ? { name: video.author.nickname, nickname: video.author.nickname, avatar: video.author.avatar }
          : undefined
      }))
    }
  })

  app.get('/videos/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const video = await app.prisma.video.findUnique({ where: { id }, include: { author: true } })
    if (!video) throw app.httpErrors.notFound()
    app.prisma.video.update({ where: { id }, data: { viewsCount: { increment: 1 } } }).catch(() => undefined)
    return video
  })
}
