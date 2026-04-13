import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { routeChat, routeGhost } from '../services/ai.js'

const ChatBody = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant', 'system']),
    content: z.string().min(1).max(8000)
  })).min(1),
  model: z.string().optional()
})

const GhostBody = z.object({
  prefix: z.string().default(''),
  suffix: z.string().default(''),
  context: z.string().optional()
})

export function registerAiRoutes(app: FastifyInstance) {
  app.post('/ai/chat', { preHandler: app.optionalAuth }, async (req) => {
    const body = ChatBody.parse(req.body)
    const text = await routeChat(body.messages, body.model)
    // Track usage
    if (req.user?.sub) {
      const totalTokens = body.messages.reduce((s, m) => s + m.content.length / 4, 0)
      app.prisma.aiUsage.create({
        data: {
          userId: req.user.sub, provider: body.model ? (body.model.split(/[-:]/)[0] || 'auto') : 'auto',
          model: body.model || 'auto', inputTokens: Math.round(totalTokens), outputTokens: Math.round(text.length / 4),
          costCny: 0, scene: 'chat'
        }
      }).catch(() => undefined)
    }
    return { text }
  })

  app.post('/ai/ghost', { preHandler: app.optionalAuth }, async (req) => {
    const body = GhostBody.parse(req.body)
    const text = await routeGhost(body.prefix, body.suffix)
    return { text }
  })

  // SSE streaming endpoint (optional)
  app.post('/ai/chat/stream', { preHandler: app.optionalAuth }, async (req, reply) => {
    const body = ChatBody.parse(req.body)
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    })
    try {
      const text = await routeChat(body.messages, body.model)
      // For MVP we chunk the final reply into ~12-char pieces
      for (let i = 0; i < text.length; i += 12) {
        reply.raw.write(`data: ${JSON.stringify({ delta: text.slice(i, i + 12) })}\n\n`)
        await new Promise((r) => setTimeout(r, 30))
      }
      reply.raw.write('data: [DONE]\n\n')
    } catch (e) {
      reply.raw.write(`data: ${JSON.stringify({ error: (e as Error).message })}\n\n`)
    } finally {
      reply.raw.end()
    }
  })
}
