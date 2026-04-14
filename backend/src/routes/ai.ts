import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  listAvailableModels,
  recommendRouteForTask,
  routeChatResult,
  routeGhostResult,
  type AiScene
} from '../services/ai.js'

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
    const result = await routeChatResult(body.messages, body.model, body.scene || 'chat')

    if (req.user?.sub) {
      const totalTokens = body.messages.reduce((sum, message) => sum + message.content.length / 4, 0)
      app.prisma.aiUsage.create({
        data: {
          userId: req.user.sub,
          provider: result.route.providerId,
          model: result.route.model,
          inputTokens: Math.round(totalTokens),
          outputTokens: Math.round(result.text.length / 4),
          costCny: 0,
          scene: body.scene || 'chat'
        }
      }).catch(() => undefined)
    }

    return {
      text: result.text,
      route: result.route
    }
  })

  app.post('/ai/ghost', { preHandler: app.optionalAuth }, async (req) => {
    const body = GhostBody.parse(req.body)
    const result = await routeGhostResult(body.prefix, body.suffix)
    return {
      text: result.text,
      route: result.route
    }
  })

  app.post('/ai/chat/stream', { preHandler: app.optionalAuth }, async (req, reply) => {
    const body = ChatBody.parse(req.body)
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    })

    try {
      const result = await routeChatResult(body.messages, body.model, body.scene || 'chat')
      reply.raw.write(`data: ${JSON.stringify({ route: result.route })}\n\n`)
      for (let index = 0; index < result.text.length; index += 12) {
        reply.raw.write(`data: ${JSON.stringify({ delta: result.text.slice(index, index + 12) })}\n\n`)
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      reply.raw.write('data: [DONE]\n\n')
    } catch (error) {
      reply.raw.write(`data: ${JSON.stringify({ error: (error as Error).message })}\n\n`)
    } finally {
      reply.raw.end()
    }
  })
}
