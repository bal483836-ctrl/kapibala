import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { rateLimitCheck } from '../db/redis.js'
import { publishTrackEvent } from '../services/community-events.js'
import { getIdeaRuntime } from '../services/idea-runtime.js'
import { publishGlobalRealtimeEvent } from './ws.js'
import {
  isPurchasableType,
  loadResourceForPurchase,
  loadUserPurchaseSet,
  checkResourceAccess,
  purchaseResource,
  applyPurchaseGate,
  PURCHASABLE_RESOURCE_TYPES,
  type PurchasableResourceType,
} from '../services/resource-purchase.js'

export const IdeaCommentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  repliesPerComment: z.coerce.number().int().min(0).max(50).default(20)
})

function normalizeAuthor(user?: { id: string; nickname: string; avatar: string | null }) {
  if (!user) return undefined
  return { id: user.id, name: user.nickname, nickname: user.nickname, avatar: user.avatar }
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

function inferDatasetFields(tags: string[]) {
  const normalized = tags.map((tag) => tag.toLowerCase())
  if (normalized.some((tag) => tag.includes('rag') || tag.includes('retrieval'))) return ['query', 'context', 'answer', 'metadata']
  if (normalized.some((tag) => tag.includes('sft') || tag.includes('instruction'))) return ['instruction', 'input', 'output', 'metadata']
  if (normalized.some((tag) => tag.includes('vision') || tag.includes('ocr'))) return ['image', 'question', 'answer', 'source']
  return ['instruction', 'input', 'output', 'metadata']
}

function inferSkillImports(category: string, tags: string[]) {
  const values = [category, ...tags].join(' ').toLowerCase()
  if (values.includes('agent')) return ['skill-creator', 'agent-template', 'workflow-examples']
  if (values.includes('prompt')) return ['prompt-template', 'few-shot-examples', 'evaluation-cases']
  return ['SKILL.md', 'examples.json', 'prompt-template']
}

function inferMcpRelated(capabilities: string[]) {
  const normalized = capabilities.map((item) => item.toLowerCase())
  if (normalized.some((item) => item.includes('browser'))) return ['browser-automation', 'web-search', 'page-capture']
  if (normalized.some((item) => item.includes('file'))) return ['filesystem', 'document-loader', 'workspace-sync']
  if (normalized.some((item) => item.includes('db'))) return ['postgres-toolkit', 'redis-admin', 'mysql-query']
  return ['filesystem', 'browser', 'search']
}

function paginated(q: Record<string, unknown>) {
  return {
    page: Math.max(1, Number(q.page || 1)),
    pageSize: Math.min(50, Math.max(1, Number(q.pageSize || 20))),
    kw: (q.q as string | undefined)?.trim() || undefined,
    tag: (q.tag as string | undefined) || undefined
  }
}

/**
 * 先审后发模式：只加载已审核通过（visibility=PUBLIC）的资源ID
 * 没有 searchProjection 记录或 visibility 不是 PUBLIC 的资源都不展示
 */
async function loadApprovedResourceIds(app: FastifyInstance, sourceType: string) {
  const rows = await app.prisma.searchProjection.findMany({
    where: {
      sourceType,
      visibility: 'PUBLIC'
    },
    select: { sourceId: true }
  }).catch(() => [])

  return rows.map((row) => row.sourceId)
}

/** 向后兼容：旧函数名映射 */
async function loadHiddenResourceIds(app: FastifyInstance, sourceType: string) {
  return loadApprovedResourceIds(app, sourceType)
}

async function ensureResourceVisible(app: FastifyInstance, sourceType: string, sourceId: string) {
  const projection = await app.prisma.searchProjection.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId } },
    select: { visibility: true }
  }).catch(() => null)

  // 先审后发：没有记录或不是 PUBLIC 都视为不可见
  if (!projection || projection.visibility !== 'PUBLIC') {
    throw app.httpErrors.notFound()
  }
}

/**
 * 资源创建后自动插入待审核的 searchProjection 记录
 * visibility=PRIVATE + moderationAction=pending
 */
async function createPendingProjection(app: FastifyInstance, input: {
  sourceType: string
  sourceId: string
  ownerId: string
  title: string
  excerpt?: string
  tags?: string[]
}) {
  await app.prisma.searchProjection.upsert({
    where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } },
    create: {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      ownerId: input.ownerId,
      title: input.title,
      excerpt: input.excerpt || null,
      tags: input.tags || [],
      visibility: 'PRIVATE',
      payload: {
        moderationAction: 'pending',
        moderationReason: '等待管理员审核',
        submittedAt: new Date().toISOString(),
      },
    },
    update: {},
  }).catch(() => null)
}

async function buildToolReviewPayload(app: FastifyInstance, toolId: string, currentUserId?: string) {
  const reviews = await app.prisma.toolReview.findMany({
    where: { toolId },
    orderBy: { createdAt: 'desc' }
  })

  const userIds = [...new Set(reviews.map((item) => item.userId))]
  const users = userIds.length
    ? await app.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, nickname: true, username: true, avatar: true }
      })
    : []
  const userMap = new Map(users.map((user) => [user.id, user]))

  const total = reviews.length
  const average = total ? Math.round((reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / total) * 10) / 10 : 0
  const breakdown = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: reviews.filter((item) => Number(item.rating || 0) === stars).length
  }))

  return {
    summary: {
      average,
      total,
      breakdown
    },
    items: reviews.map((item) => {
      const user = userMap.get(item.userId)
      const displayName = user?.nickname || user?.username || `user_${item.userId.slice(-4)}`
      return {
        id: item.id,
        userId: item.userId,
        author: displayName,
        avatar: user?.avatar || null,
        rating: Number(item.rating || 0),
        content: item.content || '',
        createdAt: item.createdAt,
        editable: currentUserId ? currentUserId === item.userId : false
      }
    })
  }
}

export function registerResourceRoutes(app: FastifyInstance) {
  app.get('/models', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    const approvedIds = await loadApprovedResourceIds(app, 'model')
    where.id = approvedIds.length ? { in: approvedIds } : { in: [] }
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

    const purchasedSet = await loadUserPurchaseSet(app.prisma, req.user?.sub, 'model', items.map((i: any) => i.id))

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
        rewardsCount: model.rewardsCount,
        rewardPoints: model.rewardPoints,
        rewardAmount: Number(model.rewardAmount),
        pricing: (model as any).pricing ?? 'free',
        price: Number((model as any).price ?? 0),
        isPurchased: purchasedSet.has(model.id),
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        author: normalizeAuthor(model.author)
      }))
    }
  })

  app.get('/models/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const model = await app.prisma.model.findUnique({ where: { id }, include: { author: true } })
    if (!model) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核资源，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === model.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview) await ensureResourceVisible(app, 'model', model.id)

    const pricing = (model as any).pricing ?? 'free'
    const price = Number((model as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: model.id, type: 'model', authorId: model.authorId, pricing, price },
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })

    const dto: any = {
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
      rewardsCount: model.rewardsCount,
      rewardPoints: model.rewardPoints,
      rewardAmount: Number(model.rewardAmount),
      pricing, price,
      files: model.files,
      benchmarks: model.benchmarks,
      providers: ['DeepSeek API', 'vLLM', 'TGI', 'Ollama'],
      tree: ['📦 Base Model', '├ 🔧 Instruct Variant', '└ 🔧 Quantized Variant'],
      architecture: model.modality?.toLowerCase().includes('vision') ? 'Vision Transformer' : 'Transformer Decoder',
      tensorType: 'BF16',
      trainCutoff: model.updatedAt,
      paper: model.repoUrl,
      author: normalizeAuthor(model.author),
      createdAt: model.createdAt,
      updatedAt: model.updatedAt
    }
    // 付费未购：清空下载/仓库相关字段，由前端按 locked 状态展示购买入口
    return applyPurchaseGate(dto, access, ['repoUrl', 'files', 'paper'])
  })

  app.post('/models/:id/download', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const model = await app.prisma.model.findUnique({ where: { id }, select: { id: true, authorId: true, pricing: true, price: true } as any })
    if (!model) throw app.httpErrors.notFound()
    const pricing = (model as any).pricing ?? 'free'
    const price = Number((model as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: model.id, type: 'model', authorId: model.authorId, pricing, price },
      viewerId: req.user!.sub,
      viewerRole: (req.user as any)?.role,
    })
    if (!access.hasAccess) {
      throw app.httpErrors.forbidden('该模型为付费资源，请先购买后再下载')
    }
    await app.prisma.model.update({ where: { id }, data: { downloadsCount: { increment: 1 } } })
    void publishTrackEvent({
      eventName: 'resource.downloaded',
      category: 'resource',
      userId: req.user!.sub,
      properties: { resourceType: 'model', resourceId: id },
    })
    return { url: `/uploads/models/${id}.tar.gz` }
  })

  app.get('/datasets', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    const approvedIds = await loadApprovedResourceIds(app, 'dataset')
    where.id = approvedIds.length ? { in: approvedIds } : { in: [] }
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

    const purchasedSet = await loadUserPurchaseSet(app.prisma, req.user?.sub, 'dataset', items.map((i: any) => i.id))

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
        likes: 0,
        rewardsCount: dataset.rewardsCount,
        rewardPoints: dataset.rewardPoints,
        rewardAmount: Number(dataset.rewardAmount),
        pricing: (dataset as any).pricing ?? 'free',
        price: Number((dataset as any).price ?? 0),
        isPurchased: purchasedSet.has(dataset.id),
        createdAt: dataset.createdAt,
        updatedAt: dataset.updatedAt,
        author: normalizeAuthor(dataset.author)
      }))
    }
  })

  app.get('/datasets/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const dataset = await app.prisma.dataset.findUnique({ where: { id }, include: { author: true } })
    if (!dataset) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核资源，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === dataset.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview) await ensureResourceVisible(app, 'dataset', dataset.id)
    const fields = inferDatasetFields(dataset.tags)
    const pricing = (dataset as any).pricing ?? 'free'
    const price = Number((dataset as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: dataset.id, type: 'dataset', authorId: dataset.authorId, pricing, price },
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })
    const dto: any = {
      id: dataset.id,
      name: dataset.name,
      description: dataset.description,
      size: dataset.size,
      rows: dataset.rows,
      format: dataset.format,
      license: dataset.license,
      url: dataset.url,
      tags: dataset.tags,
      downloads: dataset.downloadsCount,
      likes: 0,
      rewardsCount: dataset.rewardsCount,
      rewardPoints: dataset.rewardPoints,
      rewardAmount: Number(dataset.rewardAmount),
      pricing, price,
      fields,
      previewRows: [
        Object.fromEntries(fields.map((field, index) => [field, index === 0 ? '示例值' : `${field}-sample`])),
        Object.fromEntries(fields.map((field, index) => [field, index === 0 ? '示例值 2' : `${field}-sample-2`]))
      ],
      files: [
        { name: 'README.md', size: '12 KB' },
        { name: 'schema.json', size: '1.4 KB' },
        { name: `${dataset.name}.parquet`, size: dataset.size || '—' }
      ],
      author: normalizeAuthor(dataset.author),
      createdAt: dataset.createdAt,
      updatedAt: dataset.updatedAt
    }
    // 付费未购：隐藏下载 url + previewRows + files
    return applyPurchaseGate(dto, access, ['url', 'previewRows', 'files'])
  })

  app.get('/tools/categories', async () => {
    const rows = await app.prisma
      .$queryRaw<Array<{ category: string; count: bigint }>>`
        SELECT category, COUNT(*)::bigint AS count FROM "Tool" GROUP BY category ORDER BY count DESC
      `
      .catch(() => [])
    return rows.map((row: (typeof rows)[number]) => ({ key: row.category, name: row.category, count: Number(row.count) }))
  })

  app.get('/tools', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = { status: 'published' }
    // 工具可见性以 Tool.status 为唯一真源：
    //   - 用户提交：默认 pending，管理员 approve → status='published'（同时创建 PUBLIC projection）
    //   - 管理员直接创建：默认 status='published'（不经过 projection）
    //   - reject/paused → 不在此列表
    // 这样既覆盖 admin 直接上架的工具，也避免 status 与 projection 不一致导致的漏出/泄露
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

    const purchasedSet = await loadUserPurchaseSet(app.prisma, req.user?.sub, 'tool', items.map((i: any) => i.id))

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((tool: (typeof items)[number]) => {
        const price = Number((tool as any).price ?? 0)
        const isPurchased = purchasedSet.has(tool.id)
        const isPaid = tool.pricing !== 'free' && price > 0
        return {
          id: tool.id,
          name: tool.name,
          slug: tool.slug,
          tagline: tool.tagline,
          description: tool.description,
          category: tool.category,
          pricing: tool.pricing,
          price,
          // 列表不直接给跳转 url，避免付费工具被无购买地刷取
          url: isPaid && !isPurchased ? null : tool.url,
          isPurchased,
          isPaid,
          stars: tool.stars,
          reviews: tool.reviewsCount,
          rewardsCount: tool.rewardsCount,
          rewardPoints: tool.rewardPoints,
          rewardAmount: Number(tool.rewardAmount),
          tags: tool.tags,
          cover: tool.cover,
          icon: tool.icon
        }
      })
    }
  })

  app.get('/tools/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const tool = await app.prisma.tool.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: {
        author: {
          select: { id: true, nickname: true, avatar: true }
        }
      }
    })
    if (!tool) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核资源，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    // 工具以 Tool.status='published' 作为唯一可见性真源，覆盖用户提交（审核后）与管理员直接创建两条路径
    const isOwner = req.user?.sub === tool.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview && tool.status !== 'published') {
      throw app.httpErrors.notFound()
    }
    const reviewPayload = await buildToolReviewPayload(app, tool.id)
    const price = Number((tool as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: tool.id, type: 'tool', authorId: tool.authorId || '', pricing: tool.pricing, price },
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })
    const dto: any = {
      id: tool.id,
      name: tool.name,
      slug: tool.slug,
      tagline: tool.tagline,
      description: tool.description,
      category: tool.category,
      pricing: tool.pricing,
      price,
      url: tool.url,
      stars: tool.stars,
      reviews: tool.reviewsCount,
      rewardsCount: tool.rewardsCount,
      rewardPoints: tool.rewardPoints,
      rewardAmount: Number(tool.rewardAmount),
      tags: tool.tags,
      cover: tool.cover,
      icon: tool.icon,
      author: normalizeAuthor(tool.author || undefined),
      reviewSummary: reviewPayload.summary,
      reviewsList: reviewPayload.items
    }
    // 付费未购：隐藏工具跳转 URL；其它详情/评测保留以便用户做购买决策
    return applyPurchaseGate(dto, access, ['url'])
  })

  app.get('/tools/:id/reviews', async (req) => {
    const id = (req.params as { id: string }).id
    const tool = await app.prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: { id: true } })
    if (!tool) throw app.httpErrors.notFound()
    return buildToolReviewPayload(app, tool.id)
  })

  app.post('/tools/:id/reviews', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = z.object({
      rating: z.number().int().min(1).max(5),
      content: z.string().trim().min(1).max(500)
    }).parse(req.body)

    const tool = await app.prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: { id: true } })
    if (!tool) throw app.httpErrors.notFound()

    await app.prisma.toolReview.upsert({
      where: { toolId_userId: { toolId: tool.id, userId: req.user!.sub } },
      create: {
        toolId: tool.id,
        userId: req.user!.sub,
        rating: body.rating,
        content: body.content
      },
      update: {
        rating: body.rating,
        content: body.content
      }
    })

    const reviewsCount = await app.prisma.toolReview.count({ where: { toolId: tool.id } })
    await app.prisma.tool.update({ where: { id: tool.id }, data: { reviewsCount } })

    return buildToolReviewPayload(app, tool.id, req.user!.sub)
  })

  app.get('/skills', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    const approvedIds = await loadApprovedResourceIds(app, 'skill')
    where.id = approvedIds.length ? { in: approvedIds } : { in: [] }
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

    const purchasedSet = await loadUserPurchaseSet(app.prisma, req.user?.sub, 'skill', items.map((i: any) => i.id))

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((skill: (typeof items)[number]) => {
        const pricing = (skill as any).pricing ?? 'free'
        const price = Number((skill as any).price ?? 0)
        const isPurchased = purchasedSet.has(skill.id)
        const isPaid = pricing !== 'free' && price > 0
        return {
          id: skill.id,
          name: skill.name,
          description: skill.description,
          category: skill.category,
          tags: skill.tags,
          // 付费 + 未购：列表预览也不返回核心内容
          prompt: isPaid && !isPurchased ? null : skill.prompt,
          examples: isPaid && !isPurchased ? [] : toStringArray(skill.examples),
          downloads: skill.downloadsCount,
          likes: skill.likesCount,
          rewardsCount: skill.rewardsCount,
          rewardPoints: skill.rewardPoints,
          rewardAmount: Number(skill.rewardAmount),
          pricing, price,
          isPurchased,
          isPaid,
          createdAt: skill.createdAt,
          updatedAt: skill.updatedAt,
          author: normalizeAuthor(skill.author)
        }
      })
    }
  })

  app.get('/skills/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const skill = await app.prisma.skill.findUnique({ where: { id }, include: { author: true } })
    if (!skill) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核资源，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === skill.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview) await ensureResourceVisible(app, 'skill', skill.id)
    const pricing = (skill as any).pricing ?? 'free'
    const price = Number((skill as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: skill.id, type: 'skill', authorId: skill.authorId, pricing, price },
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })
    const dto: any = {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      category: skill.category,
      tags: skill.tags,
      prompt: skill.prompt,
      examples: toStringArray(skill.examples),
      downloads: skill.downloadsCount,
      likes: skill.likesCount,
      rewardsCount: skill.rewardsCount,
      rewardPoints: skill.rewardPoints,
      rewardAmount: Number(skill.rewardAmount),
      pricing, price,
      relatedImports: inferSkillImports(skill.category, skill.tags),
      files: [
        { name: 'SKILL.md', size: '8 KB' },
        { name: 'examples.json', size: '4 KB' },
        { name: 'prompt.txt', size: '2 KB' }
      ],
      author: normalizeAuthor(skill.author),
      createdAt: skill.createdAt,
      updatedAt: skill.updatedAt
    }
    // 付费未购：技能的 prompt/examples/relatedImports 是核心内容
    return applyPurchaseGate(dto, access, ['prompt', 'examples', 'relatedImports', 'files'])
  })

  app.get('/mcp', { preHandler: app.optionalAuth }, async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const where: any = {}
    const approvedIds = await loadApprovedResourceIds(app, 'mcp')
    where.id = approvedIds.length ? { in: approvedIds } : { in: [] }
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

    const purchasedSet = await loadUserPurchaseSet(app.prisma, req.user?.sub, 'mcp', items.map((i: any) => i.id))

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((server: (typeof items)[number]) => {
        const pricing = (server as any).pricing ?? 'free'
        const price = Number((server as any).price ?? 0)
        const isPurchased = purchasedSet.has(server.id)
        const isPaid = pricing !== 'free' && price > 0
        return {
          id: server.id,
          name: server.name,
          slug: server.slug,
          description: server.description,
          // 付费 + 未购：列表不直接给 url，避免被刷
          url: isPaid && !isPurchased ? null : server.url,
          capabilities: server.capabilities,
          tags: server.tags,
          status: server.status,
          rewardsCount: server.rewardsCount,
          rewardPoints: server.rewardPoints,
          rewardAmount: Number(server.rewardAmount),
          pricing, price,
          isPurchased,
          isPaid,
          createdAt: server.createdAt,
          updatedAt: server.updatedAt
        }
      })
    }
  })

  app.get('/mcp/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const server = await app.prisma.mcpServer.findFirst({ where: { OR: [{ id }, { slug: id }] }, include: { author: true } })
    if (!server) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核资源，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = req.user?.sub === server.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview) await ensureResourceVisible(app, 'mcp', server.id)
    const pricing = (server as any).pricing ?? 'free'
    const price = Number((server as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: server.id, type: 'mcp', authorId: server.authorId, pricing, price },
      viewerId: req.user?.sub,
      viewerRole: (req.user as any)?.role,
    })
    const dto: any = {
      id: server.id,
      name: server.name,
      slug: server.slug,
      description: server.description,
      url: server.url,
      capabilities: server.capabilities,
      tags: server.tags,
      status: server.status,
      rewardsCount: server.rewardsCount,
      rewardPoints: server.rewardPoints,
      rewardAmount: Number(server.rewardAmount),
      pricing, price,
      installCommand: server.url || `npx ${server.slug}`,
      related: inferMcpRelated(server.capabilities),
      author: normalizeAuthor(server.author),
      createdAt: server.createdAt,
      updatedAt: server.updatedAt
    }
    // 付费未购：MCP 的 url 与 installCommand 是真正的接入入口
    return applyPurchaseGate(dto, access, ['url', 'installCommand'])
  })

  app.get('/videos', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const approvedVideoIds = await loadApprovedResourceIds(app, 'video')
    const where: any = { publishedAt: { not: null } }
    where.id = approvedVideoIds.length ? { in: approvedVideoIds } : { in: [] }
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

    const videoIds = items.map((v: (typeof items)[number]) => v.id)
    const bookmarkGroups = videoIds.length
      ? await app.prisma.bookmark.groupBy({
          by: ['targetId'],
          where: { targetType: 'video', targetId: { in: videoIds } },
          _count: { _all: true }
        })
      : []
    const bookmarkMap = new Map<string, number>(
      bookmarkGroups.map((g: { targetId: string; _count: { _all: number } }) => [g.targetId, g._count._all])
    )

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
        bookmarksCount: bookmarkMap.get(video.id) || 0,
        rewardsCount: video.rewardsCount,
        rewardPoints: video.rewardPoints,
        rewardAmount: Number(video.rewardAmount),
        publishedAt: video.publishedAt || video.createdAt,
        author: video.author
          ? { name: video.author.nickname, nickname: video.author.nickname, avatar: video.author.avatar }
          : undefined
      }))
    }
  })

  app.get('/videos/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const isPreview = (req.query as Record<string, string>).preview === '1'
    const video = await app.prisma.video.findUnique({
      where: { id },
      include: {
        author: true,
        column: { select: { id: true, title: true, cover: true, pricing: true, price: true } }
      }
    })
    if (!video || (!video.publishedAt && !isPreview)) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核视频，其他人必须审核通过
    const isOwner = req.user?.sub === video.authorId
    if (!isPreview && !isOwner) await ensureResourceVisible(app, 'video', video.id)
    // 注意：播放量不再在打开详情时自增；改为前端在 <video> 真正开始播放后调用
    // POST /videos/:id/view，Redis 去重，更贴近\"真实播放\"语义

    // 登录态：附带当前用户的点赞/收藏状态
    let liked = false
    let bookmarked = false
    if (req.user?.sub) {
      const [likeKey, bm] = await Promise.all([
        app.redis.get(`like:video:${id}:${req.user.sub}`),
        app.prisma.bookmark.findUnique({
          where: { userId_targetType_targetId: { userId: req.user.sub, targetType: 'video', targetId: id } }
        }).catch(() => null)
      ])
      liked = !!likeKey
      bookmarked = !!bm
    }
    const bookmarksCount = await app.prisma.bookmark.count({ where: { targetType: 'video', targetId: id } })

    // 统一与列表接口同名字段：views/likes（而非 Prisma 的 viewsCount/likesCount），
    // 这样前端 Video 类型在列表与详情通用
    const dto: any = {
      ...video,
      views: (video as any).viewsCount,
      likes: (video as any).likesCount,
      rewardAmount: Number((video as any).rewardAmount),
      liked,
      bookmarked,
      bookmarksCount
    }
    // 为作者本人附加审核状态信息
    if (isOwner) {
      dto.reviewStatus = (video as any).reviewStatus || 'pending'
      dto.reviewNote = (video as any).reviewNote || null
    }
    return dto
  })

  // ── 相关推荐 ────────────────────────────────────────────────────────────────
  // 作者其他视频（权重较低）+ 标签重合度高的视频（权重较高）
  app.get('/videos/:id/related', async (req) => {
    const { id } = req.params as { id: string }
    const limit = Math.min(20, Number((req.query as any)?.limit) || 8)
    const base = await app.prisma.video.findUnique({
      where: { id }, select: { id: true, authorId: true, tags: true }
    })
    if (!base) throw app.httpErrors.notFound()

    const approvedIds = await loadApprovedResourceIds(app, 'video')
    if (!approvedIds.length) return { items: [] }
    const idsSet = approvedIds.filter(x => x !== id)
    if (!idsSet.length) return { items: [] }

    const candidates = await app.prisma.video.findMany({
      where: {
        id: { in: idsSet },
        publishedAt: { not: null },
        OR: [
          { authorId: base.authorId },
          base.tags.length ? { tags: { hasSome: base.tags } } : { id: 'never' }
        ]
      },
      include: { author: true },
      orderBy: { publishedAt: 'desc' },
      take: 60
    })

    const baseTagSet = new Set(base.tags)
    const scored = candidates.map((v) => {
      const overlap = v.tags.filter((t: string) => baseTagSet.has(t)).length
      // 权重：标签重合 *10，作者相同 +3，作为兜底加新鲜度（log of days inverse）
      const score = overlap * 10 + (v.authorId === base.authorId ? 3 : 0)
      return { v, score }
    })
    scored.sort((a, b) => b.score - a.score || (+new Date(b.v.publishedAt!) - +new Date(a.v.publishedAt!)))

    // 必含至少 1 个作者其他视频（若有）
    const result: typeof candidates = []
    const fromAuthor = scored.filter(s => s.v.authorId === base.authorId)
    if (fromAuthor.length) result.push(fromAuthor[0].v)
    for (const s of scored) {
      if (result.length >= limit) break
      if (!result.find(r => r.id === s.v.id)) result.push(s.v)
    }

    return {
      items: result.map((v) => ({
        id: v.id,
        title: v.title,
        cover: v.cover,
        duration: v.duration,
        views: v.viewsCount,
        likes: v.likesCount,
        publishedAt: v.publishedAt || v.createdAt,
        tags: v.tags,
        fromSameAuthor: v.authorId === base.authorId,
        author: v.author ? { id: v.author.id, name: v.author.nickname, nickname: v.author.nickname, avatar: v.author.avatar } : undefined
      }))
    }
  })

  // ── 修改视频（仅作者：章节编辑等） ─────────────────────────────────────────
  app.patch('/videos/:id', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      chapters: z.array(z.object({
        time: z.number().min(0),
        title: z.string().min(1).max(120)
      })).max(50).optional(),
      description: z.string().max(5000).optional(),
      tags: z.array(z.string()).max(20).optional(),
    }).parse(req.body)

    const v = await app.prisma.video.findUnique({ where: { id }, select: { authorId: true } })
    if (!v) throw app.httpErrors.notFound()
    if (v.authorId !== req.user!.sub) throw app.httpErrors.forbidden('仅作者可修改')

    const updated = await app.prisma.video.update({
      where: { id },
      data: {
        ...(body.chapters !== undefined ? { chapters: body.chapters as any } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
      }
    })
    return { id: updated.id, chapters: updated.chapters, description: updated.description, tags: updated.tags }
  })

  // ── AI 生成章节草稿（基于标题/简介/时长，由作者审阅后保存） ──────────────────
  // ── 语义信息：作者或管理员可手动重新生成（视频上传时已自动触发一次） ──
  app.post('/videos/:id/semantic/regenerate', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const v = await app.prisma.video.findUnique({ where: { id }, select: { authorId: true } })
    if (!v) throw app.httpErrors.notFound()
    const me = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { role: true } })
    const isAuthor = v.authorId === req.user!.sub
    const isAdmin = me?.role === 'ADMIN'
    if (!isAuthor && !isAdmin) throw app.httpErrors.forbidden('仅作者或管理员可重新生成视频语义')
    const { generateVideoSemantic } = await import('../services/video-semantic.js')
    const result = await generateVideoSemantic({ prisma: app.prisma, videoId: id, triggeredByUserId: req.user!.sub })
    if (!result) throw app.httpErrors.badGateway('AI 语义生成失败，请稍后重试')
    return { ok: true, summary: result.summary, topics: result.topics }
  })

  app.post('/videos/:id/ai-chapters', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const v = await app.prisma.video.findUnique({
      where: { id }, select: { authorId: true, title: true, description: true, duration: true, tags: true }
    })
    if (!v) throw app.httpErrors.notFound()
    if (v.authorId !== req.user!.sub) throw app.httpErrors.forbidden('仅作者可生成')
    if (!v.duration || v.duration < 30) throw app.httpErrors.badRequest('视频时长过短，无需章节')

    const { routeChatResult } = await import('../services/ai.js')
    const prompt = `你是视频内容编辑助手。仅根据下面的视频元信息，给出合理的章节大纲草稿（不要编造未提及的细节）。
- 视频时长：${v.duration} 秒
- 标题：${v.title}
- 简介：${v.description || '(无)'}
- 标签：${(v.tags || []).join('、') || '(无)'}

要求：
1. 输出 3–8 个章节
2. 每个章节: { "time": 秒数(整数,从0开始递增), "title": "10–20字小标题" }
3. 最后一个章节起始时间不超过 ${Math.max(0, v.duration - 30)} 秒
4. 严格输出 JSON 数组，不要包裹 markdown、不要解释`

    let result
    try {
      result = await routeChatResult([
        { role: 'system', content: '只输出严格的 JSON 数组，不要解释。' },
        { role: 'user', content: prompt }
      ], undefined, 'chat')
    } catch (err: any) {
      throw app.httpErrors.serviceUnavailable(`AI 调用失败：${err?.message || '未知错误'}`)
    }

    // 解析模型返回
    let raw = result.text.trim()
    const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (fenceMatch) raw = fenceMatch[1].trim()
    let parsed: any
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw app.httpErrors.badGateway('AI 返回的章节格式无法解析，请稍后重试或手工填写')
    }
    if (!Array.isArray(parsed)) throw app.httpErrors.badGateway('AI 返回非数组')
    const chapters = parsed
      .map((c: any) => ({
        time: Math.max(0, Math.floor(Number(c.time) || 0)),
        title: String(c.title || '').trim().slice(0, 120)
      }))
      .filter((c: any) => c.title)
      .sort((a: any, b: any) => a.time - b.time)
      .slice(0, 8)
    // 截断超出时长的章节
    const valid = chapters.filter((c: any) => c.time < v.duration)
    return { chapters: valid, suggested: true }
  })

  // ── 视频弹幕 ────────────────────────────────────────────────────────────────
  app.get('/videos/:id/danmaku', async (req) => {
    const { id } = req.params as { id: string }
    const limit = Math.min(5000, Math.max(50, Number((req.query as any)?.limit) || 2000))
    const items = await app.prisma.danmaku.findMany({
      where: { videoId: id, deletedAt: null },
      orderBy: { time: 'asc' },
      take: limit,
      select: { id: true, content: true, time: true, color: true, type: true, userId: true, createdAt: true }
    })
    return { items }
  })

  app.post('/videos/:id/danmaku', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      content: z.string().trim().min(1).max(100),
      time: z.number().min(0),
      color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).default('#ffffff'),
      type: z.enum(['scroll', 'top', 'bottom']).default('scroll')
    }).parse(req.body)
    const v = await app.prisma.video.findUnique({ where: { id }, select: { id: true, publishedAt: true, duration: true } })
    if (!v || !v.publishedAt) throw app.httpErrors.notFound()
    // 节流：同一用户对同一视频 2 秒内最多 1 条
    const throttleKey = `dm:throttle:${id}:${req.user!.sub}`
    if (await app.redis.get(throttleKey)) throw app.httpErrors.tooManyRequests('发送过于频繁，请稍后再试')
    await app.redis.set(throttleKey, '1', 'EX', 2)
    const t = Math.max(0, Math.min(body.time, v.duration || body.time))
    const dm = await app.prisma.danmaku.create({
      data: { videoId: id, userId: req.user!.sub, content: body.content, time: t, color: body.color, type: body.type },
      select: { id: true, content: true, time: true, color: true, type: true, userId: true, createdAt: true }
    })
    return dm
  })

  app.delete('/videos/:id/danmaku/:dmId', { preHandler: app.authenticate }, async (req) => {
    const { id, dmId } = req.params as { id: string; dmId: string }
    const dm = await app.prisma.danmaku.findUnique({ where: { id: dmId } })
    if (!dm || dm.videoId !== id || dm.deletedAt) throw app.httpErrors.notFound()
    // 视频作者 / 弹幕发送者本人可删
    const video = await app.prisma.video.findUnique({ where: { id }, select: { authorId: true } })
    const canDelete = dm.userId === req.user!.sub || video?.authorId === req.user!.sub
    if (!canDelete) throw app.httpErrors.forbidden('无权删除此弹幕')
    await app.prisma.danmaku.update({ where: { id: dmId }, data: { deletedAt: new Date() } })
    return { deleted: true }
  })

  // ── 视频评论 ────────────────────────────────────────────────────────────────
  app.get('/videos/:id/comments', async (req) => {
    const { id } = req.params as { id: string }
    const q = req.query as { page?: string; pageSize?: string }
    const page = Math.max(1, Number(q.page) || 1)
    const pageSize = Math.min(50, Math.max(1, Number(q.pageSize) || 20))
    const [total, items] = await Promise.all([
      app.prisma.videoComment.count({ where: { videoId: id, parentId: null, deletedAt: null } }),
      app.prisma.videoComment.findMany({
        where: { videoId: id, parentId: null, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          author: { select: { id: true, nickname: true, avatar: true, avatarColor: true } },
          replies: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
            take: 5,
            include: { author: { select: { id: true, nickname: true, avatar: true, avatarColor: true } } }
          }
        }
      })
    ])
    return { total, page, pageSize, hasMore: page * pageSize < total, items }
  })

  app.post('/videos/:id/comments', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const body = z.object({
      content: z.string().trim().min(1).max(2000),
      parentId: z.string().optional()
    }).parse(req.body)
    const video = await app.prisma.video.findUnique({ where: { id }, select: { id: true, publishedAt: true } })
    if (!video || !video.publishedAt) throw app.httpErrors.notFound()
    if (body.parentId) {
      const parent = await app.prisma.videoComment.findUnique({ where: { id: body.parentId }, select: { videoId: true } })
      if (!parent || parent.videoId !== id) throw app.httpErrors.badRequest('父评论不存在')
    }
    const created = await app.prisma.videoComment.create({
      data: { videoId: id, authorId: req.user!.sub, content: body.content, parentId: body.parentId || null },
      include: { author: { select: { id: true, nickname: true, avatar: true, avatarColor: true } } }
    })
    if (!body.parentId) {
      await app.prisma.video.update({ where: { id }, data: { commentsCount: { increment: 1 } } }).catch(() => undefined)
    }
    return created
  })

  app.delete('/videos/:id/comments/:commentId', { preHandler: app.authenticate }, async (req) => {
    const { id, commentId } = req.params as { id: string; commentId: string }
    const c = await app.prisma.videoComment.findUnique({ where: { id: commentId } })
    if (!c || c.videoId !== id || c.deletedAt) throw app.httpErrors.notFound()
    // 仅作者本人可删
    if (c.authorId !== req.user!.sub) throw app.httpErrors.forbidden('无权删除此评论')
    await app.prisma.videoComment.update({ where: { id: commentId }, data: { deletedAt: new Date(), content: '[已删除]' } })
    if (!c.parentId) {
      await app.prisma.video.update({ where: { id }, data: { commentsCount: { decrement: 1 } } }).catch(() => undefined)
    }
    return { deleted: true }
  })
  // ── 创建模型 ──────────────────────────────────────────────────────────────
  app.post('/models', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(2).max(100),
      displayName: z.string().min(2).max(200),
      description: z.string().max(5000),
      parameters: z.string().optional(),
      context: z.string().optional(),
      license: z.string().default('MIT'),
      repoUrl: z.string().url().optional(),
      modality: z.string().optional(),
      tags: z.array(z.string()).default([]),
      pricing: z.enum(['free', 'paid']).default('free'),
      price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
    }).parse(req.body)
    if (body.pricing !== 'free' && body.price <= 0) {
      throw app.httpErrors.badRequest('付费资源必须设置价格 > 0')
    }
    const model = await app.prisma.model.create({
      data: { ...body, authorId: req.user!.sub } as any
    })
    await createPendingProjection(app, {
      sourceType: 'model',
      sourceId: model.id,
      ownerId: req.user!.sub,
      title: body.displayName || body.name,
      excerpt: body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'model', contentId: model.id, title: body.displayName || body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: model.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 点赞模型 ──────────────────────────────────────────────────────────────
  app.post('/models/:id/like', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = `like:model:${id}:${req.user!.sub}`
    const already = await app.redis.get(key)
    if (already) {
      await app.redis.del(key)
      await app.prisma.model.update({ where: { id }, data: { likesCount: { decrement: 1 } } })
      return { liked: false }
    }
    await app.redis.set(key, '1', 'EX', 86400 * 365)
    await app.prisma.model.update({ where: { id }, data: { likesCount: { increment: 1 } } })
    return { liked: true }
  })

  // ── 创建数据集 ────────────────────────────────────────────────────────────
  app.post('/datasets', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(5000),
      size: z.string().default('unknown'),
      format: z.string().optional(),
      license: z.string().default('CC-BY-4.0'),
      tags: z.array(z.string()).default([]),
      pricing: z.enum(['free', 'paid']).default('free'),
      price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
    }).parse(req.body)
    if (body.pricing !== 'free' && body.price <= 0) {
      throw app.httpErrors.badRequest('付费资源必须设置价格 > 0')
    }
    const dataset = await app.prisma.dataset.create({
      data: { ...body, authorId: req.user!.sub } as any
    })
    await createPendingProjection(app, {
      sourceType: 'dataset',
      sourceId: dataset.id,
      ownerId: req.user!.sub,
      title: body.name,
      excerpt: body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'dataset', contentId: dataset.id, title: body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: dataset.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 点赞数据集 ────────────────────────────────────────────────────────────
  app.post('/datasets/:id/like', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = `like:dataset:${id}:${req.user!.sub}`
    const already = await app.redis.get(key)
    if (already) {
      await app.redis.del(key)
      return { liked: false }
    }
    await app.redis.set(key, '1', 'EX', 86400 * 365)
    return { liked: true }
  })

  // ── 创建 Skill ────────────────────────────────────────────────────────────
  app.post('/skills', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(5000),
      category: z.string().default('general'),
      prompt: z.string().optional(),
      examples: z.array(z.string()).default([]),
      tags: z.array(z.string()).default([]),
      pricing: z.enum(['free', 'paid']).default('free'),
      price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
    }).parse(req.body)
    if (body.pricing !== 'free' && body.price <= 0) {
      throw app.httpErrors.badRequest('付费资源必须设置价格 > 0')
    }
    const skill = await app.prisma.skill.create({
      data: { ...body, authorId: req.user!.sub } as any
    })
    await createPendingProjection(app, {
      sourceType: 'skill',
      sourceId: skill.id,
      ownerId: req.user!.sub,
      title: body.name,
      excerpt: body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'skill', contentId: skill.id, title: body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: skill.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 使用 Skill（下载计数）────────────────────────────────────────────────
  app.post('/skills/:id/use', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const skill = await app.prisma.skill.findUnique({ where: { id }, select: { id: true, authorId: true, prompt: true, examples: true, pricing: true, price: true } as any })
    if (!skill) throw app.httpErrors.notFound()
    const pricing = (skill as any).pricing ?? 'free'
    const price = Number((skill as any).price ?? 0)
    const access = await checkResourceAccess(app.prisma, {
      resource: { id: skill.id, type: 'skill', authorId: skill.authorId, pricing, price },
      viewerId: req.user!.sub,
      viewerRole: (req.user as any)?.role,
    })
    if (!access.hasAccess) {
      throw app.httpErrors.forbidden('该 Skill 为付费资源，请先购买后再使用')
    }
    await app.prisma.skill.update({ where: { id }, data: { downloadsCount: { increment: 1 } } })
    return { prompt: skill.prompt, examples: skill.examples }
  })

  // ── 点赞 Skill ────────────────────────────────────────────────────────────
  app.post('/skills/:id/like', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = `like:skill:${id}:${req.user!.sub}`
    const already = await app.redis.get(key)
    if (already) {
      await app.redis.del(key)
      await app.prisma.skill.update({ where: { id }, data: { likesCount: { decrement: 1 } } })
      return { liked: false }
    }
    await app.redis.set(key, '1', 'EX', 86400 * 365)
    await app.prisma.skill.update({ where: { id }, data: { likesCount: { increment: 1 } } })
    return { liked: true }
  })

  // ── 创建 MCP Server ───────────────────────────────────────────────────────
  app.post('/mcp', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(2).max(100),
      slug: z.string().min(2).max(100).optional(),
      description: z.string().max(5000),
      url: z.string().url().optional(),
      capabilities: z.array(z.string()).default([]),
      tags: z.array(z.string()).default([]),
      pricing: z.enum(['free', 'paid']).default('free'),
      price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
    }).parse(req.body)
    if (body.pricing !== 'free' && body.price <= 0) {
      throw app.httpErrors.badRequest('付费资源必须设置价格 > 0')
    }
    // 生成唯一 slug：优先使用用户提供的，否则从 name 生成，并追加随机后缀避免冲突
    const baseSlug = body.slug || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mcp'
    const slug = `${baseSlug}-${Date.now().toString(36)}`
    const server = await app.prisma.mcpServer.create({
      data: { ...body, slug, authorId: req.user!.sub } as any
    })
    await createPendingProjection(app, {
      sourceType: 'mcp',
      sourceId: server.id,
      ownerId: req.user!.sub,
      title: body.name,
      excerpt: body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'mcp', contentId: server.id, title: body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: server.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 创建工具 ──────────────────────────────────────────────────────────────
  app.post('/tools', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      name: z.string().min(2).max(100),
      slug: z.string().min(2).max(100).optional(),
      tagline: z.string().max(200).optional(),
      description: z.string().max(5000),
      category: z.string().default('general'),
      pricing: z.enum(['free', 'freemium', 'paid']).default('free'),
      price: z.number().min(0).max(99999).multipleOf(0.01).default(0),
      url: z.string().url(),
      tags: z.array(z.string()).default([]),
      cover: z.string().optional(),
      icon: z.string().optional(),
    }).parse(req.body)
    if (body.pricing === 'paid' && body.price <= 0) {
      throw app.httpErrors.badRequest('付费工具必须设置价格 > 0')
    }
    // 生成唯一 slug
    const baseSlug = body.slug || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tool'
    const slug = `${baseSlug}-${Date.now().toString(36)}`
    const tool = await app.prisma.tool.create({
      data: { ...body, slug, authorId: req.user!.sub }
    })
    await createPendingProjection(app, {
      sourceType: 'tool',
      sourceId: tool.id,
      ownerId: req.user!.sub,
      title: body.name,
      excerpt: body.description?.slice(0, 200) || body.tagline,
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'tool', contentId: tool.id, title: body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: tool.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 收藏工具 ──────────────────────────────────────────────────────────────
  app.post('/tools/:id/star', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = `star:tool:${id}:${req.user!.sub}`
    const already = await app.redis.get(key)
    if (already) {
      await app.redis.del(key)
      await app.prisma.tool.update({ where: { id }, data: { stars: { decrement: 1 } } })
      return { starred: false }
    }
    await app.redis.set(key, '1', 'EX', 86400 * 365)
    await app.prisma.tool.update({ where: { id }, data: { stars: { increment: 1 } } })
    return { starred: true }
  })

  // ── 真实播放计数 ────────────────────────────────────────────────────────────
  // 由前端在 <video> 元素首次触发 play 事件后调用。Redis 30 分钟窗口去重
  // （登录用户按 userId，匿名按 IP），避免一次播放被反复刷新。
  app.post('/videos/:id/view', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const exists = await app.prisma.video.findUnique({ where: { id }, select: { id: true, publishedAt: true } })
    if (!exists || !exists.publishedAt) throw app.httpErrors.notFound()
    const identity = req.user?.sub || (req.headers['x-forwarded-for'] as string) || req.ip || 'anon'
    const key = `view:video:${id}:${identity}`
    const already = await app.redis.get(key)
    if (already) return { counted: false }
    await app.redis.set(key, '1', 'EX', 1800)  // 30 分钟去重窗口
    await app.prisma.video.update({ where: { id }, data: { viewsCount: { increment: 1 } } }).catch(() => undefined)
    return { counted: true }
  })

  // ── 点赞视频 ──────────────────────────────────────────────────────────────
  app.post('/videos/:id/like', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const key = `like:video:${id}:${req.user!.sub}`
    const already = await app.redis.get(key)
    if (already) {
      await app.redis.del(key)
      await app.prisma.video.update({ where: { id }, data: { likesCount: { decrement: 1 } } })
      return { liked: false }
    }
    await app.redis.set(key, '1', 'EX', 86400 * 365)
    await app.prisma.video.update({ where: { id }, data: { likesCount: { increment: 1 } } })
    return { liked: true }
  })

  // ── 上传视频 ──────────────────────────────────────────────────────────────
  app.post('/videos', { preHandler: app.authenticate }, async (req) => {
    const body = z.object({
      title: z.string().min(2).max(200),
      description: z.string().max(5000).optional(),
      cover: z.string().optional(),
      duration: z.number().int().min(0).default(0),
      playUrl: z.string().optional(),
      tags: z.array(z.string()).default([]),
      columnId: z.string().optional(),
      chapters: z.array(z.object({
        time: z.number().min(0),
        title: z.string().min(1).max(120)
      })).max(50).optional(),
    }).parse(req.body)
    // 校验专栏归属：必须是当前用户拥有的专栏
    let columnId: string | null = null
    if (body.columnId) {
      const col = await app.prisma.column.findUnique({ where: { id: body.columnId }, select: { authorId: true } })
      if (!col || col.authorId !== req.user!.sub) {
        throw app.httpErrors.badRequest('仅能将视频加入自己创建的专栏')
      }
      columnId = body.columnId
    }
    const video = await app.prisma.video.create({
      data: {
        title: body.title,
        description: body.description,
        cover: body.cover ?? '',
        duration: body.duration,
        playUrl: body.playUrl ?? '',
        tags: body.tags,
        columnId,
        authorId: req.user!.sub,
        chapters: (body.chapters && body.chapters.length) ? (body.chapters as any) : undefined,
        transcodingStatus: body.playUrl ? 'pending' : 'none'
      }
    })
    // 异步入队转码（失败不影响发布）
    if (body.playUrl && body.playUrl.startsWith('/uploads/')) {
      try {
        const { enqueueVideoTranscode } = await import('../queue/video-transcode.js')
        await enqueueVideoTranscode({ videoId: video.id, sourceUrl: body.playUrl })
      } catch (err) {
        app.log.warn({ err, videoId: video.id }, '入队转码任务失败，视频仍可用原画质播放')
      }
    }
    // 后台触发语义信息生成（不依赖 ASR；纯基于元数据 + AI 推断）；失败不影响发布
    void (async () => {
      try {
        const { generateVideoSemantic } = await import('../services/video-semantic.js')
        await generateVideoSemantic({ prisma: app.prisma, videoId: video.id, triggeredByUserId: req.user!.sub })
      } catch (err) {
        app.log.warn({ err, videoId: video.id }, '视频语义信息生成失败，可稍后由作者手动触发')
      }
    })()
    await createPendingProjection(app, {
      sourceType: 'video',
      sourceId: video.id,
      ownerId: req.user!.sub,
      title: body.title,
      excerpt: body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'video', contentId: video.id, title: body.title, authorId: req.user!.sub, ts: Date.now() })
    return { id: video.id, status: 'pending', message: '资源已提交，等待管理员审核后将在社区展示' }
  })

  // ── 获取用户发布的资源列表 ────────────────────────────────────────────────────────────────────
  app.get('/resources/mine', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const [models, datasets, skills, mcps, tools, videos, ideas] = await Promise.all([
      app.prisma.model.count({ where: { authorId: userId } }),
      app.prisma.dataset.count({ where: { authorId: userId } }),
      app.prisma.skill.count({ where: { authorId: userId } }),
      app.prisma.mcpServer.count({ where: { authorId: userId } }),
      app.prisma.tool.count({ where: { authorId: userId } }),
      app.prisma.video.count({ where: { authorId: userId } }),
      app.prisma.idea.count({ where: { authorId: userId } }),
    ])
    return { models, datasets, skills, mcps, tools, videos, ideas }
  })

  // ── Ideas (HuggingFace Spaces-like) ──────────────────────────────────────────────────────

  app.get('/ideas', async (req) => {
    const q = paginated(req.query as Record<string, unknown>)
    const query = req.query as Record<string, unknown>
    const where: any = {}

    const approvedIds = await loadApprovedResourceIds(app, 'idea')
    where.id = approvedIds.length ? { in: approvedIds } : { in: [] }

    if (q.tag) where.tags = { has: q.tag }
    if (q.kw) {
      where.OR = [
        { name: { contains: q.kw, mode: 'insensitive' } },
        { description: { contains: q.kw, mode: 'insensitive' } },
        { tagline: { contains: q.kw, mode: 'insensitive' } }
      ]
    }
    if (query.category && query.category !== '全部') {
      where.category = query.category as string
    }
    if (query.status) {
      where.status = query.status as string
    }
    if (query.sdk) {
      where.sdk = query.sdk as string
    }

    const sortField = (query.sort as string) || 'trending'
    let orderBy: any = { createdAt: 'desc' }
    if (sortField === 'likes') orderBy = { likesCount: 'desc' }
    else if (sortField === 'views') orderBy = { viewsCount: 'desc' }
    else if (sortField === 'recent') orderBy = { createdAt: 'desc' }
    else if (sortField === 'trending') orderBy = [{ likesCount: 'desc' }, { viewsCount: 'desc' }]

    const [total, items] = await Promise.all([
      app.prisma.idea.count({ where }),
      app.prisma.idea.findMany({
        where,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: { select: { id: true, nickname: true, avatar: true, username: true } } },
        orderBy
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((idea: (typeof items)[number]) => ({
        id: idea.id,
        name: idea.name,
        slug: idea.slug,
        tagline: idea.tagline,
        description: idea.description,
        category: idea.category,
        tags: idea.tags,
        status: idea.status,
        sdk: idea.sdk,
        embedUrl: idea.embedUrl,
        cover: idea.cover,
        icon: idea.icon,
        hardware: idea.hardware,
        likes: idea.likesCount,
        views: idea.viewsCount,
        forks: idea.forksCount,
        comments: idea.commentsCount,
        rewardsCount: idea.rewardsCount,
        rewardPoints: idea.rewardPoints,
        rewardAmount: Number(idea.rewardAmount),
        author: normalizeAuthor(idea.author),
        createdAt: idea.createdAt,
        updatedAt: idea.updatedAt,
        publishedAt: idea.publishedAt
      }))
    }
  })

  app.get('/ideas/categories', async () => {
    const ideas = await app.prisma.idea.groupBy({
      by: ['category'],
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } }
    })
    return ideas.map((item: (typeof ideas)[number]) => ({
      key: item.category,
      name: item.category,
      count: item._count.id
    }))
  })

  app.get('/ideas/:id', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user?.sub

    const idea = await app.prisma.idea.findUnique({
      where: { id },
      include: { author: { select: { id: true, nickname: true, avatar: true, username: true } } }
    })
    if (!idea) throw app.httpErrors.notFound()
    // 先审后发：作者本人可查看未审核 Idea，其他人必须审核通过
    // preview=1 参数允许管理后台预览未审核内容
    const isOwner = userId === idea.authorId
    const isPreview = (req.query as Record<string, string>).preview === '1'
    if (!isOwner && !isPreview) await ensureResourceVisible(app, 'idea', id)

    // 更新浏览数
    await app.prisma.idea.update({ where: { id }, data: { viewsCount: { increment: 1 } } }).catch(() => {})

    // 查询当前用户的点赞和收藏状态
    let isLiked = false
    let isBookmarked = false
    if (userId && app.prisma.ideaLike && app.prisma.ideaBookmark) {
      try {
        const [likeRow, bmRow] = await Promise.all([
          app.prisma.ideaLike.findUnique({ where: { ideaId_userId: { ideaId: id, userId } } }),
          app.prisma.ideaBookmark.findUnique({ where: { ideaId_userId: { ideaId: id, userId } } })
        ])
        isLiked = !!likeRow
        isBookmarked = !!bmRow
      } catch { /* table may not exist yet */ }
    }

    const dto: any = {
      id: idea.id,
      name: idea.name,
      slug: idea.slug,
      tagline: idea.tagline,
      description: idea.description,
      category: idea.category,
      tags: idea.tags,
      status: idea.status,
      sdk: idea.sdk,
      embedUrl: idea.embedUrl,
      repoUrl: idea.repoUrl,
      cover: idea.cover,
      icon: idea.icon,
      license: idea.license,
      hardware: idea.hardware,
      introHeading: idea.introHeading,
      introParagraphs: idea.introParagraphs,
      features: idea.features,
      usageSections: idea.usageSections,
      likes: idea.likesCount,
      views: idea.viewsCount + 1,
      forks: idea.forksCount,
      comments: idea.commentsCount,
      rewardsCount: idea.rewardsCount,
      rewardPoints: idea.rewardPoints,
      rewardAmount: Number(idea.rewardAmount),
      isLiked,
      isBookmarked,
      author: normalizeAuthor(idea.author),
      createdAt: idea.createdAt,
      updatedAt: idea.updatedAt,
      publishedAt: idea.publishedAt
    }
    // 作者本人附加审核状态信息，便于个人中心展示「打回原因 / 建议修改」
    if (isOwner) {
      dto.reviewStatus = (idea as any).reviewStatus || 'pending'
      dto.reviewNote = (idea as any).reviewNote || null
      dto.publishedWithSuggestion = (idea as any).publishedWithSuggestion || false
    }
    return dto
  })

  app.post('/ideas', { preHandler: app.authenticate }, async (req) => {
    const rawBody = req.body as {
      name?: string
      title?: string  // 兼容前端传 title 字段
      slug?: string
      tagline?: string
      description?: string
      category?: string
      tags?: string[]
      sdk?: string
      embedUrl?: string
      repoUrl?: string
      cover?: string
      icon?: string
      license?: string
      hardware?: string
      introHeading?: string
      introParagraphs?: string[]
      features?: any
      usageSections?: any
      // App 运行配置
      appMode?: string           // EXTERNAL | CONTAINER
      externalUrl?: string       // 外部部署 URL
      codeArchiveUrl?: string    // 代码压缩包 URL
      codeSize?: number          // 代码包大小
      entryFile?: string         // 入口文件
      runtimeVersion?: string    // 运行时版本
      containerPort?: number     // 应用端口
      containerMemory?: number   // 内存限制 MB
      containerCpu?: number      // CPU 核数
      containerEnv?: Array<{ key: string; value: string }> // 环境变量
    }
    // 兼容 name 和 title 字段
    const body = { ...rawBody, name: rawBody.name || rawBody.title || '' }
    if (!body.name) throw app.httpErrors.badRequest('name 或 title 字段不能为空')
    if (!body.description) throw app.httpErrors.badRequest('description 字段不能为空')
    const slug = body.slug ? `${body.slug}-${Date.now().toString(36)}` : (body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'idea') + '-' + Date.now().toString(36)
    const idea = await app.prisma.idea.create({
      data: {
        authorId: req.user!.sub,
        name: body.name,
        slug,
        tagline: body.tagline || null,
        description: body.description,
        category: body.category || 'AI 应用',
        tags: body.tags || [],
        sdk: (body.sdk as any) || 'GRADIO',
        embedUrl: body.embedUrl || body.externalUrl || null,
        repoUrl: body.repoUrl || null,
        cover: body.cover || null,
        icon: body.icon || null,
        license: body.license || null,
        hardware: body.hardware || null,
        introHeading: body.introHeading || null,
        introParagraphs: body.introParagraphs || [],
        features: body.features || null,
        usageSections: body.usageSections || null,
        status: 'BUILDING',
        // App 运行配置
        appMode: (['EXTERNAL', 'CONTAINER'].includes((body.appMode || '').toUpperCase()) ? (body.appMode as string).toUpperCase() : 'EXTERNAL') as any,
        externalUrl: body.externalUrl || null,
        codeArchiveUrl: body.codeArchiveUrl || null,
        codeSize: body.codeSize || null,
        entryFile: body.entryFile || null,
        runtimeVersion: body.runtimeVersion || null,
        containerPort: body.containerPort || null,
        containerMemory: body.containerMemory || null,
        containerCpu: body.containerCpu || null,
        containerEnv: body.containerEnv || undefined,
      }
    })
    await createPendingProjection(app, {
      sourceType: 'idea',
      sourceId: idea.id,
      ownerId: req.user!.sub,
      title: body.name,
      excerpt: body.tagline || body.description?.slice(0, 200),
      tags: body.tags,
    })
    void publishTrackEvent({
      eventName: 'content.idea.created',
      category: 'content',
      userId: req.user!.sub,
      properties: { ideaId: idea.id, category: idea.category, tagsCount: (body.tags || []).length },
    })
    void publishGlobalRealtimeEvent({ type: 'content.submitted', contentType: 'idea', contentId: idea.id, title: body.name, authorId: req.user!.sub, ts: Date.now() })
    return { id: idea.id, slug: idea.slug, status: 'pending', message: 'Idea 已提交，等待管理员审核后将在社区展示' }
  })

  app.post('/ideas/:id/like', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    if (!app.prisma.ideaLike) throw app.httpErrors.serviceUnavailable('请先执行 npx prisma generate && npx prisma migrate deploy')
    const idea = await app.prisma.idea.findUnique({ where: { id } })
    if (!idea) throw app.httpErrors.notFound()
    try {
      const existing = await app.prisma.ideaLike.findUnique({ where: { ideaId_userId: { ideaId: id, userId } } })
      if (existing) {
        await app.prisma.ideaLike.delete({ where: { id: existing.id } })
        await app.prisma.idea.update({ where: { id }, data: { likesCount: { decrement: 1 } } }).catch(() => {})
        return { liked: false, likes: Math.max(0, idea.likesCount - 1) }
      } else {
        await app.prisma.ideaLike.create({ data: { ideaId: id, userId } })
        await app.prisma.idea.update({ where: { id }, data: { likesCount: { increment: 1 } } }).catch(() => {})
        void publishTrackEvent({
          eventName: 'community.idea.liked',
          category: 'community',
          userId,
          properties: { ideaId: id },
        })
        return { liked: true, likes: idea.likesCount + 1 }
      }
    } catch (e: any) {
      if (e.code === 'P2021') throw app.httpErrors.serviceUnavailable('请先执行 npx prisma migrate deploy 创建 IdeaLike 表')
      throw e
    }
  })

  app.post('/ideas/:id/bookmark', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    if (!app.prisma.ideaBookmark) throw app.httpErrors.serviceUnavailable('请先执行 npx prisma generate && npx prisma migrate deploy')
    const idea = await app.prisma.idea.findUnique({ where: { id } })
    if (!idea) throw app.httpErrors.notFound()
    try {
      const existing = await app.prisma.ideaBookmark.findUnique({ where: { ideaId_userId: { ideaId: id, userId } } })
      if (existing) {
        await app.prisma.ideaBookmark.delete({ where: { id: existing.id } })
        return { bookmarked: false }
      } else {
        await app.prisma.ideaBookmark.create({ data: { ideaId: id, userId } })
        return { bookmarked: true }
      }
    } catch (e: any) {
      if (e.code === 'P2021') throw app.httpErrors.serviceUnavailable('请先执行 npx prisma migrate deploy 创建 IdeaBookmark 表')
      throw e
    }
  })

  app.post('/ideas/:id/fork', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const original = await app.prisma.idea.findUnique({ where: { id } })
    if (!original) throw app.httpErrors.notFound()
    const slug = `${original.slug}-fork-${Date.now().toString(36)}`
    const forked = await app.prisma.idea.create({
      data: {
        authorId: req.user!.sub,
        name: `${original.name} (Fork)`,
        slug,
        tagline: original.tagline,
        description: original.description,
        category: original.category,
        tags: original.tags,
        sdk: original.sdk,
        embedUrl: original.embedUrl,
        repoUrl: original.repoUrl,
        cover: original.cover,
        icon: original.icon,
        license: original.license,
        hardware: original.hardware,
        introHeading: original.introHeading,
        introParagraphs: original.introParagraphs,
        features: original.features as any,
        usageSections: original.usageSections as any,
        status: 'BUILDING',
      }
    })
    await app.prisma.idea.update({ where: { id }, data: { forksCount: { increment: 1 } } })
    return { id: forked.id, slug: forked.slug }
  })

  // ── Idea Comments ────────────────────────────────────────────────────────────

  app.get('/ideas/:id/comments', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    await ensureResourceVisible(app, 'idea', id)

    const query = IdeaCommentsQuerySchema.parse(req.query ?? {})

    const list = await app.prisma.ideaComment.findMany({
      where: { ideaId: id, deletedAt: null, parentId: null },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        author: { select: { id: true, nickname: true, username: true, avatar: true } },
        replies: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          take: query.repliesPerComment,
          include: { author: { select: { id: true, nickname: true, username: true, avatar: true } } }
        }
      }
    })

    const userId = req.user?.sub
    const commentIds = list.flatMap((comment) => [comment.id, ...comment.replies.map((reply) => reply.id)])
    const likedSet = new Set<string>()
    if (userId && commentIds.length) {
      const likedRows = await app.prisma.ideaCommentLike.findMany({
        where: { userId, commentId: { in: commentIds } },
        select: { commentId: true }
      })
      likedRows.forEach((row) => likedSet.add(row.commentId))
    }

    const mapAuthor = (author: { id: string; nickname: string; username: string; avatar: string | null } | null) =>
      author ? { id: author.id, nickname: author.nickname, username: author.username, avatar: author.avatar } : null

    return list.map((comment) => ({
      id: comment.id,
      ideaId: comment.ideaId,
      content: comment.content,
      likes: comment.likesCount,
      isLiked: likedSet.has(comment.id),
      createdAt: comment.createdAt,
      author: mapAuthor(comment.author),
      replies: comment.replies.map((reply) => ({
        id: reply.id,
        ideaId: reply.ideaId,
        content: reply.content,
        likes: reply.likesCount,
        isLiked: likedSet.has(reply.id),
        createdAt: reply.createdAt,
        author: mapAuthor(reply.author),
        parentId: reply.parentId
      }))
    }))
  })

  app.post('/ideas/:id/comments', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    await ensureResourceVisible(app, 'idea', id)

    const userId = req.user!.sub
    const gate = await rateLimitCheck(`rl:idea-comment:${userId}`, 10, 60).catch(() => ({ allowed: true, current: 0 }))
    if (!gate.allowed) {
      throw app.httpErrors.tooManyRequests('评论过于频繁，请稍后再试')
    }

    const body = z.object({
      content: z.string().trim().min(1).max(2000),
      parentId: z.string().trim().min(1).optional()
    }).parse(req.body)

    if (body.parentId) {
      const parent = await app.prisma.ideaComment.findUnique({
        where: { id: body.parentId },
        select: { id: true, ideaId: true, deletedAt: true }
      })
      if (!parent || parent.ideaId !== id || parent.deletedAt) {
        throw app.httpErrors.badRequest('回复目标不存在')
      }
    }

    const created = await app.prisma.ideaComment.create({
      data: {
        ideaId: id,
        authorId: req.user!.sub,
        content: body.content,
        parentId: body.parentId || null
      },
      include: { author: { select: { id: true, nickname: true, username: true, avatar: true } } }
    })
    await app.prisma.idea.update({ where: { id }, data: { commentsCount: { increment: 1 } } }).catch(() => undefined)

    return {
      id: created.id,
      ideaId: created.ideaId,
      content: created.content,
      likes: created.likesCount,
      isLiked: false,
      createdAt: created.createdAt,
      parentId: created.parentId,
      author: created.author
        ? { id: created.author.id, nickname: created.author.nickname, username: created.author.username, avatar: created.author.avatar }
        : null,
      replies: []
    }
  })

  app.post('/ideas/:ideaId/comments/:commentId/like', { preHandler: app.authenticate }, async (req) => {
    const { ideaId, commentId } = req.params as { ideaId: string; commentId: string }

    const comment = await app.prisma.ideaComment.findUnique({
      where: { id: commentId },
      select: { id: true, ideaId: true, deletedAt: true, likesCount: true }
    })
    if (!comment || comment.ideaId !== ideaId || comment.deletedAt) {
      throw app.httpErrors.notFound('评论不存在')
    }

    const userId = req.user!.sub
    const existing = await app.prisma.ideaCommentLike.findUnique({
      where: { commentId_userId: { commentId, userId } }
    })

    if (existing) {
      await app.prisma.$transaction([
        app.prisma.ideaCommentLike.delete({ where: { id: existing.id } }),
        app.prisma.ideaComment.update({
          where: { id: commentId },
          data: { likesCount: { decrement: 1 } }
        })
      ])
      return { liked: false, likes: Math.max(0, comment.likesCount - 1) }
    }

    await app.prisma.$transaction([
      app.prisma.ideaCommentLike.create({ data: { commentId, userId } }),
      app.prisma.ideaComment.update({
        where: { id: commentId },
        data: { likesCount: { increment: 1 } }
      })
    ])
    return { liked: true, likes: comment.likesCount + 1 }
  })

  // 用户忽略建议直接发布 idea
  app.post('/ideas/:id/publish-with-suggestion', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id } })
    if (!idea) throw app.httpErrors.notFound('Idea 不存在')
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('无权操作')
    if ((idea as any).reviewStatus !== 'suggested') throw app.httpErrors.badRequest('当前状态不允许直接发布')
    await app.prisma.idea.update({
      where: { id },
      data: {
        reviewStatus: 'approved',
        publishedWithSuggestion: true,
        publishedAt: new Date(),
      } as any
    })
    return { ok: true }
  })

  // ── Idea App Runtime API ────────────────────────────────────────────────────────

  // 获取 App 运行状态（公开接口）
  app.get('/ideas/:id/runtime', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const runtime = getIdeaRuntime(app)
    return runtime.getContainerStatus(id)
  })

  // 获取 App 运行 URL（公开接口）
  app.get('/ideas/:id/app-url', { preHandler: app.optionalAuth }, async (req) => {
    const { id } = req.params as { id: string }
    const runtime = getIdeaRuntime(app)
    return runtime.getAppUrl(id)
  })

  // 获取构建日志（作者才能看）
  app.get('/ideas/:id/build-logs', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以查看构建日志')
    const runtime = getIdeaRuntime(app)
    return runtime.getBuildLogs(id)
  })

  // 触发构建（作者才能操作）
  app.post('/ideas/:id/build', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以触发构建')
    if (idea.appMode !== 'CONTAINER') throw app.httpErrors.badRequest('当前为外部链接模式，无需构建')
    if (!idea.codeArchiveUrl) throw app.httpErrors.badRequest('请先上传代码包')
    const runtime = getIdeaRuntime(app)
    const result = await runtime.triggerBuild({
      ideaId: id,
      sdk: idea.sdk,
      codeArchiveUrl: idea.codeArchiveUrl,
      entryFile: idea.entryFile || undefined,
      runtimeVersion: idea.runtimeVersion || undefined,
      containerPort: idea.containerPort || undefined,
      containerMemory: idea.containerMemory || undefined,
      containerCpu: idea.containerCpu || undefined,
      containerEnv: (idea.containerEnv as any) || undefined,
    })
    return result
  })

  // 停止容器（作者才能操作）
  app.post('/ideas/:id/stop', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以停止容器')
    const runtime = getIdeaRuntime(app)
    return runtime.stopContainer(id)
  })

  // 重启容器（作者才能操作）
  app.post('/ideas/:id/restart', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以重启容器')
    const runtime = getIdeaRuntime(app)
    return runtime.restartContainer(id)
  })

  // 暂停容器（作者才能操作）
  app.post('/ideas/:id/pause', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以暂停容器')
    const runtime = getIdeaRuntime(app)
    return runtime.pauseContainer(id)
  })

  // 恢复容器（作者才能操作）
  app.post('/ideas/:id/resume', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以恢复容器')
    const runtime = getIdeaRuntime(app)
    return runtime.resumeContainer(id)
  })

  // 更新 App 配置（作者才能操作）
  app.patch('/ideas/:id/app-config', { preHandler: app.authenticate }, async (req) => {
    const { id } = req.params as { id: string }
    const userId = req.user!.sub
    const idea = await app.prisma.idea.findUnique({ where: { id }, select: { authorId: true } })
    if (!idea) throw app.httpErrors.notFound()
    if (idea.authorId !== userId) throw app.httpErrors.forbidden('只有作者可以修改配置')
    const body = req.body as {
      appMode?: string
      externalUrl?: string
      codeArchiveUrl?: string
      codeSize?: number
      entryFile?: string
      runtimeVersion?: string
      containerPort?: number
      containerMemory?: number
      containerCpu?: number
      containerEnv?: Array<{ key: string; value: string }>
    }
    const data: any = {}
    if (body.appMode !== undefined) data.appMode = body.appMode
    if (body.externalUrl !== undefined) { data.externalUrl = body.externalUrl; data.embedUrl = body.externalUrl }
    if (body.codeArchiveUrl !== undefined) data.codeArchiveUrl = body.codeArchiveUrl
    if (body.codeSize !== undefined) data.codeSize = body.codeSize
    if (body.entryFile !== undefined) data.entryFile = body.entryFile
    if (body.runtimeVersion !== undefined) data.runtimeVersion = body.runtimeVersion
    if (body.containerPort !== undefined) data.containerPort = body.containerPort
    if (body.containerMemory !== undefined) data.containerMemory = body.containerMemory
    if (body.containerCpu !== undefined) data.containerCpu = body.containerCpu
    if (body.containerEnv !== undefined) data.containerEnv = body.containerEnv
    await app.prisma.idea.update({ where: { id }, data })
    return { ok: true }
  })

  // ── 通用资源购买 ───────────────────────────────────────────────────────────
  // POST /resources/:type/:id/purchase  type ∈ model|dataset|skill|mcp|tool
  // 即时结算（与 reward 投币一致，无 7 天冻结）。已购则幂等返回。
  app.post('/resources/:type/:id/purchase', { preHandler: app.authenticate }, async (req) => {
    const params = req.params as { type: string; id: string }
    if (!isPurchasableType(params.type)) {
      throw app.httpErrors.badRequest(`不支持的资源类型：${params.type}，仅支持 ${PURCHASABLE_RESOURCE_TYPES.join('/')}`)
    }
    const resource = await loadResourceForPurchase(app.prisma, params.type, params.id)
    if (!resource) throw app.httpErrors.notFound('资源不存在')
    if (resource.pricing === 'free' || resource.price <= 0) {
      throw app.httpErrors.badRequest('该资源为免费资源，无需购买')
    }
    if (!resource.authorId) {
      throw app.httpErrors.badRequest('该资源没有作者，无法购买')
    }

    let result
    try {
      result = await app.prisma.$transaction((tx) => purchaseResource(tx, { resource, buyerId: req.user!.sub }))
    } catch (e: any) {
      if (e?.code === 'INSUFFICIENT_BALANCE') throw app.httpErrors.badRequest(e.message)
      if (e?.code === 'SELF_PURCHASE') throw app.httpErrors.badRequest(e.message)
      if (e?.code === 'NOT_PAID') throw app.httpErrors.badRequest(e.message)
      throw e
    }

    if (result.isNewPurchase) {
      void publishTrackEvent({
        eventName: 'resource.purchased' as any,
        category: 'resource',
        userId: req.user!.sub,
        properties: { resourceType: resource.type, resourceId: resource.id, amount: result.amount, sellerId: resource.authorId },
      })
      // 通知作者
      const refUrl =
        resource.type === 'mcp' ? `/plaza/mcp/${resource.id}`
          : resource.type === 'post' ? `/feed/post/${resource.id}`
          : `/plaza/${resource.type}s/${resource.id}`
      await app.prisma.notification.create({
        data: {
          userId: resource.authorId,
          type: 'SYSTEM' as any,
          title: `新付费购买 💰`,
          body: `《${resource.title}》获得新的购买，收入 ¥${result.amount.toFixed(2)}（已入账可提现）`,
          refUrl,
          metadata: { resourceType: resource.type, resourceId: resource.id, amount: result.amount } as any,
        },
      }).catch(() => undefined)
    }

    return {
      ok: true,
      purchaseId: result.purchaseId,
      amount: result.amount,
      isNewPurchase: result.isNewPurchase,
      message: result.isNewPurchase ? '购买成功' : '你已购买过该资源',
    }
  })

  // 查询当前用户的购买状态（轻量查询，前端在详情/列表外的场景使用）
  app.get('/resources/:type/:id/purchase-status', { preHandler: app.optionalAuth }, async (req) => {
    const params = req.params as { type: string; id: string }
    if (!isPurchasableType(params.type)) {
      throw app.httpErrors.badRequest(`不支持的资源类型：${params.type}`)
    }
    if (!req.user?.sub) return { isPurchased: false }
    const set = await loadUserPurchaseSet(app.prisma, req.user.sub, params.type, [params.id])
    return { isPurchased: set.has(params.id) }
  })

}