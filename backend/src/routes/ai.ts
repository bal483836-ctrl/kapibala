import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  listAvailableModels,
  recommendRouteForTask,
  resolveModelRoute,
  routeChatResult,
  routeChatStream,
  routeGhostResult,
  type AiScene,
  type ChatMessage
} from '../services/ai.js'
import {
  assertUserAiQuotaAvailable,
  commitUserAiQuotaUsage,
  estimateMessagesTokens,
  recordAiUsageLog
} from '../services/ai-metering.js'
import {
  acquireConcurrencySlot,
  releaseConcurrencySlot,
  reportProviderSuccess,
  reportProviderFailure,
  getConcurrencyStatus
} from '../services/ai-concurrency.js'
import {
  enforceAiRateLimit,
  getAiRateLimitUsage,
  AiRateLimitError,
  type AiRateLimitScene
} from '../services/ai-rate-limit.js'
import { env } from '../config/index.js'

const ChatBody = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant', 'system']),
    content: z.string().min(1).max(8000)
  })).min(1),
  model: z.string().optional(),
  scene: z.enum(['chat', 'ghost', 'inline', 'router']).optional()
})

const GhostBody = z.object({
  prefix: z.string().default(''),
  suffix: z.string().default(''),
  context: z.string().optional()
})

const RecommendQuery = z.object({
  prompt: z.string().default(''),
  scene: z.enum(['chat', 'ghost', 'inline', 'router']).default('chat')
})

function isCorsOriginAllowed(origin: string): boolean {
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  const manusPreviewOrigin = /^https:\/\/(\d+)-[a-z0-9-]+\.us1\.manus\.computer$/i
  return allowedOrigins.includes(origin) || manusPreviewOrigin.test(origin)
}

function buildSseHeaders(origin?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  }

  if (origin && isCorsOriginAllowed(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Credentials'] = 'true'
    headers.Vary = 'Origin'
  }

  return headers
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

const internalAiErrorPatterns = [
  /EXECABORT/i,
  /Transaction discarded/i,
  /Prisma/i,
  /\bP\d{4}\b/i,
  /database/i,
  /sql/i,
  /mysql/i,
  /tidb/i,
  /unknown column/i,
  /table .* doesn't exist/i,
  /query.*failed/i,
  /connection.*(refused|reset|closed)/i
]

function isInternalAiInfrastructureError(error: unknown): boolean {
  const message = getErrorMessage(error).trim()
  return Boolean(message) && internalAiErrorPatterns.some((pattern) => pattern.test(message))
}

function normalizeAiStreamError(error: unknown): string {
  const message = getErrorMessage(error).trim()
  if (!message) return 'AI 服务暂时不可用，请稍后重试。'

  const userVisiblePatterns = [
    /请先登录/,
    /每日额度已用尽/,
    /免费额度已用完/,
    /钱包余额不足/,
    /请前往「钱包」充值/
  ]
  if (userVisiblePatterns.some((pattern) => pattern.test(message))) {
    return message.slice(0, 240)
  }

  if (isInternalAiInfrastructureError(error)) {
    return 'AI 服务暂时不可用，请稍后重试。'
  }

  const providerPatterns = [/timeout/i, /network/i, /fetch/i, /api key/i, /unauthorized/i, /\b(401|403|429|500|502|503|504)\b/]
  if (providerPatterns.some((pattern) => pattern.test(message))) {
    return 'AI 服务暂时繁忙，请稍后重试。'
  }

  return message.length > 240 ? 'AI 服务暂时不可用，请稍后重试。' : message
}

function buildGhostMessages(prefix: string, suffix: string, context?: string): ChatMessage[] {
  const contextLine = context ? `【笔记标题/上下文】${context}\n` : ''
  return [
    {
      role: 'system',
      content: '你是一个中文/英文写作助手。只输出最多 20 个字的高质量续写，避免重复用户已写内容，不要解释，不要带引号。'
    },
    {
      role: 'user',
      content: `续写下面的文本，让语言自然连贯：\n\n${contextLine}【上文】${prefix}\n【光标位置】▌\n【下文】${suffix.slice(0, 200)}\n\n请直接输出紧接在光标后的 1 句话：`
    }
  ]
}

export function registerAiRoutes(app: FastifyInstance) {
  app.get('/ai/models', { preHandler: app.optionalAuth }, async () => {
    return {
      items: listAvailableModels()
    }
  })

  app.get('/ai/route/recommend', { preHandler: app.optionalAuth }, async (req) => {
    const query = RecommendQuery.parse(req.query)
    return {
      route: recommendRouteForTask(query.prompt, query.scene as AiScene)
    }
  })

  app.get('/ai/rate-limit', { preHandler: app.optionalAuth }, async (req) => {
    const [chat, ghost, inline] = await Promise.all([
      getAiRateLimitUsage('chat',   req.user?.sub, req.ip),
      getAiRateLimitUsage('ghost',  req.user?.sub, req.ip),
      getAiRateLimitUsage('inline', req.user?.sub, req.ip)
    ])
    return {
      authenticated: Boolean(req.user?.sub),
      scenes: { chat, ghost, inline }
    }
  })

  app.post('/ai/chat', { preHandler: app.optionalAuth }, async (req, reply) => {
    const body = ChatBody.parse(req.body)
    const scene = body.scene || 'chat'
    const taskInput = body.messages.map((message) => message.content).join('\n')
    const expectedRoute = resolveModelRoute({ scene, modelHint: body.model, taskInput })
    const estimatedInputTokens = estimateMessagesTokens(body.messages)
    const startedAt = Date.now()

    try {
      const rlScene: AiRateLimitScene = scene === 'router' ? 'chat' : (scene as AiRateLimitScene)
      await enforceAiRateLimit(rlScene, req.user?.sub, req.ip)
    } catch (err) {
      if (err instanceof AiRateLimitError) {
        reply.code(err.statusCode)
        reply.header('Retry-After', String(err.retryAfterSeconds))
        return { code: err.code, message: err.message, scene: err.scene, limit: err.limit }
      }
      throw err
    }

    await assertUserAiQuotaAvailable(app.prisma, req.user?.sub, expectedRoute.providerId, estimatedInputTokens)

    // 并发控制：获取执行许可
    const userId = req.user?.sub || 'anonymous'
    await acquireConcurrencySlot(userId, expectedRoute.providerId)

    try {
      const result = await routeChatResult(body.messages, body.model, scene)
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

      reportProviderSuccess(result.route.providerId)
      await commitUserAiQuotaUsage(app.prisma, req.user?.sub, result.route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: result.route.providerId,
        model: result.route.model,
        messages: body.messages,
        responseText: result.text,
        scene,
        source: 'api.chat',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: {
          routeSource: result.route.source,
          routeReason: result.route.reason,
          complexity: result.route.complexity
        }
      }).catch(() => undefined)

      return {
        text: result.text,
        route: result.route
      }
    } catch (error) {
      reportProviderFailure(expectedRoute.providerId)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages: body.messages,
        scene,
        source: 'api.chat',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: {
          routeSource: expectedRoute.source,
          routeReason: expectedRoute.reason,
          complexity: expectedRoute.complexity
        }
      }).catch(() => undefined)
      throw error
    } finally {
      releaseConcurrencySlot(userId)
    }
  })

  app.post('/ai/ghost', { preHandler: app.optionalAuth }, async (req, reply) => {
    const body = GhostBody.parse(req.body)
    const messages = buildGhostMessages(body.prefix, body.suffix, body.context)
    const taskInput = `${body.prefix}\n${body.suffix}`
    const expectedRoute = resolveModelRoute({ scene: 'ghost', taskInput })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()

    try {
      await enforceAiRateLimit('ghost', req.user?.sub, req.ip)
    } catch (err) {
      if (err instanceof AiRateLimitError) {
        reply.code(err.statusCode)
        reply.header('Retry-After', String(err.retryAfterSeconds))
        return { code: err.code, message: err.message, scene: err.scene, limit: err.limit }
      }
      throw err
    }

    await assertUserAiQuotaAvailable(app.prisma, req.user?.sub, expectedRoute.providerId, estimatedInputTokens)

    try {
      const result = await routeGhostResult(body.prefix, body.suffix)
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

      await commitUserAiQuotaUsage(app.prisma, req.user?.sub, result.route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: result.route.providerId,
        model: result.route.model,
        messages,
        responseText: result.text,
        scene: 'ghost',
        source: 'api.ghost',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: {
          routeSource: result.route.source,
          routeReason: result.route.reason,
          complexity: result.route.complexity,
          context: body.context || null
        }
      }).catch(() => undefined)

      return {
        text: result.text,
        route: result.route
      }
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages,
        scene: 'ghost',
        source: 'api.ghost',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: {
          routeSource: expectedRoute.source,
          routeReason: expectedRoute.reason,
          complexity: expectedRoute.complexity,
          context: body.context || null
        }
      }).catch(() => undefined)
      throw error
    }
  })

  app.post('/ai/chat/stream', { preHandler: app.optionalAuth }, async (req, reply) => {
    const body = ChatBody.parse(req.body)
    const scene = body.scene || 'chat'
    const taskInput = body.messages.map((message) => message.content).join('\n')
    const expectedRoute = resolveModelRoute({ scene, modelHint: body.model, taskInput })
    const estimatedInputTokens = estimateMessagesTokens(body.messages)
    const startedAt = Date.now()

    const abortController = new AbortController()
    req.raw.on('close', () => abortController.abort())

    reply.raw.writeHead(200, buildSseHeaders(req.headers.origin))

    const send = (event: Record<string, unknown>) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    // 并发控制：获取执行许可
    const userId = req.user?.sub || 'anonymous'

    try {
      const rlScene: AiRateLimitScene = scene === 'router' ? 'chat' : (scene as AiRateLimitScene)
      try {
        await enforceAiRateLimit(rlScene, req.user?.sub, req.ip)
      } catch (err) {
        if (err instanceof AiRateLimitError) {
          send({ error: err.message, code: err.code, retryAfterSeconds: err.retryAfterSeconds })
          reply.raw.end()
          return
        }
        throw err
      }
      try {
        await assertUserAiQuotaAvailable(app.prisma, req.user?.sub, expectedRoute.providerId, estimatedInputTokens)
      } catch (error) {
        if (!isInternalAiInfrastructureError(error)) throw error
        app.log.warn({ err: error }, '[ai.chat.stream] metering precheck failed; continuing without quota precheck')
      }
      await acquireConcurrencySlot(userId, expectedRoute.providerId)

      const { route, iterator, getText } = routeChatStream(body.messages, body.model, scene, abortController.signal)
      send({ route })

      for await (const chunk of iterator) {
        if (abortController.signal.aborted) break
        if (chunk.delta) send({ delta: chunk.delta })
        if (chunk.done) break
      }

      const responseText = getText()
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(responseText.length / 4))

      reportProviderSuccess(route.providerId)
      await commitUserAiQuotaUsage(app.prisma, req.user?.sub, route.providerId, totalTokens).catch((error) => {
        app.log.warn({ err: error }, '[ai.chat.stream] quota commit failed; continuing stream completion')
      })
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: route.providerId,
        model: route.model,
        messages: body.messages,
        responseText,
        scene,
        source: 'api.chat.stream',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: {
          routeSource: route.source,
          routeReason: route.reason,
          complexity: route.complexity
        }
      }).catch(() => undefined)

      reply.raw.write('data: [DONE]\n\n')
    } catch (error) {
      reportProviderFailure(expectedRoute.providerId)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages: body.messages,
        scene,
        source: 'api.chat.stream',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: {
          routeSource: expectedRoute.source,
          routeReason: expectedRoute.reason,
          complexity: expectedRoute.complexity
        }
      }).catch(() => undefined)
      send({ error: normalizeAiStreamError(error) })
    } finally {
      releaseConcurrencySlot(userId)
      try { reply.raw.end() } catch { /* ignore */ }
    }
  })

  // ── AI 模型市场（公开接口，展示社区上传并审核通过的模型） ─────────────────────────────────
  app.get('/ai/market/models', { preHandler: app.optionalAuth }, async (req) => {
    const q = req.query as { page?: string; pageSize?: string; tag?: string; kw?: string; framework?: string; modality?: string }
    const page = Math.max(1, parseInt(q.page || '1'))
    const pageSize = Math.min(50, Math.max(1, parseInt(q.pageSize || '20')))
    const skip = (page - 1) * pageSize
    // 只返回审核通过的模型（通过 SearchProjection.visibility=PUBLIC 判断）
    const approvedProjections = await app.prisma.searchProjection.findMany({
      where: {
        sourceType: 'model',
        visibility: 'PUBLIC',
        ...(q.tag ? { tags: { has: q.tag } } : {}),
        ...(q.kw ? { OR: [{ title: { contains: q.kw, mode: 'insensitive' } }, { excerpt: { contains: q.kw, mode: 'insensitive' } }] } : {}),
      },
      select: { sourceId: true },
      orderBy: { updatedAt: 'desc' },
    })
    const approvedIds = approvedProjections.map(p => p.sourceId)
    const modelWhere: any = {
      id: approvedIds.length ? { in: approvedIds } : { in: [] },
      ...(q.framework ? { framework: { contains: q.framework, mode: 'insensitive' } } : {}),
      ...(q.modality ? { modality: q.modality } : {}),
    }
    const [total, items] = await Promise.all([
      app.prisma.model.count({ where: modelWhere }),
      app.prisma.model.findMany({
        where: modelWhere,
        skip,
        take: pageSize,
        include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ])
    return {
      total,
      page,
      pageSize,
      hasMore: page * pageSize < total,
      items: items.map((m) => ({
        id: m.id,
        name: m.name,
        displayName: m.displayName,
        description: m.description,
        framework: m.framework,
        license: m.license,
        tags: m.tags,
        modality: m.modality,
        parameters: m.parameters,
        downloads: m.downloadsCount,
        likes: m.likesCount,
        createdAt: m.createdAt,
        author: m.author ? { id: m.author.id, username: m.author.username, nickname: m.author.nickname, avatar: m.author.avatar } : null,
      })),
    }
  })
}
