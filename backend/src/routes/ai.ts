import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  listAvailableModels,
  recommendRouteForTask,
  resolveModelRoute,
  routeChatResult,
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

function buildGhostMessages(prefix: string, suffix: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: '你是一个中文/英文写作助手。只输出最多 20 个字的高质量续写，避免重复用户已写内容，不要解释，不要带引号。'
    },
    {
      role: 'user',
      content: `续写下面的文本，让语言自然连贯：\n\n【上文】${prefix}\n【光标位置】▌\n【下文】${suffix.slice(0, 200)}\n\n请直接输出紧接在光标后的 1 句话：`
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

  app.post('/ai/chat', { preHandler: app.optionalAuth }, async (req) => {
    const body = ChatBody.parse(req.body)
    const scene = body.scene || 'chat'
    const taskInput = body.messages.map((message) => message.content).join('\n')
    const expectedRoute = resolveModelRoute({ scene, modelHint: body.model, taskInput })
    const estimatedInputTokens = estimateMessagesTokens(body.messages)
    const startedAt = Date.now()

    await assertUserAiQuotaAvailable(app.prisma, req.user?.sub, expectedRoute.providerId, estimatedInputTokens)

    try {
      const result = await routeChatResult(body.messages, body.model, scene)
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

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
    }
  })

  app.post('/ai/ghost', { preHandler: app.optionalAuth }, async (req) => {
    const body = GhostBody.parse(req.body)
    const messages = buildGhostMessages(body.prefix, body.suffix)
    const taskInput = `${body.prefix}\n${body.suffix}`
    const expectedRoute = resolveModelRoute({ scene: 'ghost', taskInput })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()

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

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    })

    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user?.sub, expectedRoute.providerId, estimatedInputTokens)
      const result = await routeChatResult(body.messages, body.model, scene)
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

      await commitUserAiQuotaUsage(app.prisma, req.user?.sub, result.route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user?.sub,
        provider: result.route.providerId,
        model: result.route.model,
        messages: body.messages,
        responseText: result.text,
        scene,
        source: 'api.chat.stream',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: {
          routeSource: result.route.source,
          routeReason: result.route.reason,
          complexity: result.route.complexity
        }
      }).catch(() => undefined)

      reply.raw.write(`data: ${JSON.stringify({ route: result.route })}\n\n`)
      for (let index = 0; index < result.text.length; index += 12) {
        reply.raw.write(`data: ${JSON.stringify({ delta: result.text.slice(index, index + 12) })}\n\n`)
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      reply.raw.write('data: [DONE]\n\n')
    } catch (error) {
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
      reply.raw.write(`data: ${JSON.stringify({ error: (error as Error).message })}\n\n`)
    } finally {
      reply.raw.end()
    }
  })
}
