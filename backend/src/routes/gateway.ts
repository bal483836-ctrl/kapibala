/**
 * OpenAI-compatible API Gateway
 * 
 * 外部用户通过平台创建的 API Key (kpbl_xxx) 调用此网关，
 * 网关验证 Key、检查配额、路由到对应的模型提供商，并记录用量和扣费。
 * 
 * 端点：
 *   POST /v1/chat/completions   — 兼容 OpenAI Chat Completions API
 *   GET  /v1/models             — 列出可用模型
 */
import type { FastifyInstance } from 'fastify'
import crypto from 'node:crypto'
import { z } from 'zod'
import {
  normalizeModelId,
  routeChatResult,
  routeChatStream,
  listAvailableModels,
  type ChatMessage
} from '../services/ai.js'
import {
  estimateMessagesTokens,
  recordAiUsageLog
} from '../services/ai-metering.js'
import {
  acquireConcurrencySlot,
  releaseConcurrencySlot,
  reportProviderSuccess,
  reportProviderFailure
} from '../services/ai-concurrency.js'

function hashKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

/** 平台手续费率 */
const PLATFORM_FEE_RATE = 0.03

const ChatCompletionBody = z.object({
  model: z.string().min(1),
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant', 'system']),
    content: z.string()
  })).min(1),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  stream: z.boolean().optional().default(false),
  top_p: z.number().min(0).max(1).optional(),
  frequency_penalty: z.number().optional(),
  presence_penalty: z.number().optional(),
  n: z.number().int().min(1).max(1).optional()
})

export function registerGatewayRoutes(app: FastifyInstance) {
  /**
   * 验证 API Key 中间件
   * 从 Authorization: Bearer kpbl_xxx 中提取 key，查询数据库验证
   */
  async function authenticateApiKey(request: any, reply: any) {
    const authHeader = request.headers.authorization || ''
    if (!authHeader.startsWith('Bearer ')) {
      reply.code(401).send({
        error: { message: 'Missing or invalid Authorization header. Expected: Bearer kpbl_xxx', type: 'invalid_request_error', code: 'invalid_api_key' }
      })
      return
    }
    const rawKey = authHeader.slice(7).trim()
    if (!rawKey.startsWith('kpbl_')) {
      reply.code(401).send({
        error: { message: 'Invalid API key format. Keys must start with kpbl_', type: 'invalid_request_error', code: 'invalid_api_key' }
      })
      return
    }
    const keyHash = hashKey(rawKey)
    const apiKey = await app.prisma.apiKey.findFirst({
      where: { keyHash, enabled: true },
      include: { user: { select: { id: true, username: true, role: true } } }
    })
    if (!apiKey) {
      reply.code(401).send({
        error: { message: 'Invalid API key or key has been disabled.', type: 'invalid_request_error', code: 'invalid_api_key' }
      })
      return
    }
    // 检查过期
    if (apiKey.expiresAt && new Date(apiKey.expiresAt) < new Date()) {
      reply.code(401).send({
        error: { message: 'API key has expired.', type: 'invalid_request_error', code: 'expired_api_key' }
      })
      return
    }
    // 检查配额（非无限配额时）
    if (!apiKey.unlimitedQuota) {
      const usedTokens = BigInt(apiKey.usedTokens || 0)
      const quotaTokens = BigInt(apiKey.quotaTokens || 0)
      if (usedTokens >= quotaTokens) {
        reply.code(429).send({
          error: { message: 'API key quota exceeded. Please top up or create a new key.', type: 'insufficient_quota', code: 'quota_exceeded' }
        })
        return
      }
    }
    // 速率限制
    if (apiKey.rateLimitPerMin && apiKey.rateLimitPerMin > 0) {
      const { rateLimitCheck } = await import('../db/redis.js')
      const limited = await rateLimitCheck(`gateway:ratelimit:${apiKey.id}`, apiKey.rateLimitPerMin, 60)
      if (limited) {
        reply.code(429).send({
          error: { message: `Rate limit exceeded. Max ${apiKey.rateLimitPerMin} requests per minute.`, type: 'rate_limit_error', code: 'rate_limit_exceeded' }
        })
        return
      }
    }
    // 挂载到 request 上
    request.apiKeyRecord = apiKey
    request.gatewayUserId = apiKey.userId
  }

  /**
   * GET /v1/models — 列出可用模型
   */
  app.get('/v1/models', { preHandler: authenticateApiKey }, async () => {
    const models = listAvailableModels()
    return {
      object: 'list',
      data: models.filter(m => m.enabled).map(m => ({
        id: m.id,
        object: 'model',
        created: Math.floor(Date.now() / 1000),
        owned_by: m.provider,
        permission: [],
        root: m.id,
        parent: null
      }))
    }
  })

  /**
   * POST /v1/chat/completions — OpenAI 兼容的 Chat Completions
   */
  app.post('/v1/chat/completions', { preHandler: authenticateApiKey }, async (req: any, reply) => {
    const body = ChatCompletionBody.parse(req.body)
    const apiKeyRecord = req.apiKeyRecord
    const userId = req.gatewayUserId
    const normalizedModel = normalizeModelId(body.model) || body.model
    const messages: ChatMessage[] = body.messages.map(m => ({ role: m.role, content: m.content }))
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()
    const requestId = `chatcmpl-${crypto.randomBytes(12).toString('hex')}`

    if (body.stream) {
      // ---- Streaming ----
      const abortController = new AbortController()
      req.raw.on('close', () => abortController.abort())

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })

      try {
        await acquireConcurrencySlot(userId, 'gateway')
        const { route, iterator, getText } = routeChatStream(messages, normalizedModel, 'chat', abortController.signal)

        // 发送初始 chunk
        for await (const chunk of iterator) {
          if (abortController.signal.aborted) break
          if (chunk.delta) {
            const sseData = {
              id: requestId,
              object: 'chat.completion.chunk',
              created: Math.floor(startedAt / 1000),
              model: normalizedModel,
              choices: [{
                index: 0,
                delta: { content: chunk.delta },
                finish_reason: null
              }]
            }
            reply.raw.write(`data: ${JSON.stringify(sseData)}\n\n`)
          }
          if (chunk.done) break
        }

        // 发送 finish
        const finishData = {
          id: requestId,
          object: 'chat.completion.chunk',
          created: Math.floor(startedAt / 1000),
          model: normalizedModel,
          choices: [{
            index: 0,
            delta: {},
            finish_reason: 'stop'
          }]
        }
        reply.raw.write(`data: ${JSON.stringify(finishData)}\n\n`)
        reply.raw.write('data: [DONE]\n\n')

        // 记录用量
        const responseText = getText()
        const outputTokens = Math.max(0, Math.ceil(responseText.length / 4))
        const totalTokens = estimatedInputTokens + outputTokens

        reportProviderSuccess(route.providerId)

        // 更新 API Key 用量
        await app.prisma.apiKey.update({
          where: { id: apiKeyRecord.id },
          data: { usedTokens: { increment: totalTokens }, lastUsedAt: new Date() }
        })

        await recordAiUsageLog({
          prisma: app.prisma,
          userId,
          provider: route.providerId,
          model: route.model,
          messages,
          responseText,
          scene: 'chat',
          source: 'gateway.stream',
          latencyMs: Date.now() - startedAt,
          status: 'success',
          metadata: { apiKeyId: apiKeyRecord.id, platformFeeRate: PLATFORM_FEE_RATE }
        }).catch(() => undefined)
      } catch (error) {
        reportProviderFailure('deepseek')
        const errData = {
          id: requestId,
          object: 'chat.completion.chunk',
          created: Math.floor(startedAt / 1000),
          model: normalizedModel,
          choices: [{
            index: 0,
            delta: {},
            finish_reason: 'stop'
          }],
          error: { message: (error as Error).message }
        }
        reply.raw.write(`data: ${JSON.stringify(errData)}\n\n`)
        reply.raw.write('data: [DONE]\n\n')
      } finally {
        releaseConcurrencySlot(userId)
        try { reply.raw.end() } catch { /* ignore */ }
      }
      return reply
    } else {
      // ---- Non-streaming ----
      await acquireConcurrencySlot(userId, 'gateway')
      try {
        const result = await routeChatResult(messages, normalizedModel, 'chat')
        const outputTokens = Math.max(0, Math.ceil(result.text.length / 4))
        const totalTokens = estimatedInputTokens + outputTokens

        reportProviderSuccess(result.route.providerId)

        // 更新 API Key 用量
        await app.prisma.apiKey.update({
          where: { id: apiKeyRecord.id },
          data: { usedTokens: { increment: totalTokens }, lastUsedAt: new Date() }
        })

        await recordAiUsageLog({
          prisma: app.prisma,
          userId,
          provider: result.route.providerId,
          model: result.route.model,
          messages,
          responseText: result.text,
          scene: 'chat',
          source: 'gateway.chat',
          latencyMs: Date.now() - startedAt,
          status: 'success',
          metadata: { apiKeyId: apiKeyRecord.id, platformFeeRate: PLATFORM_FEE_RATE }
        }).catch(() => undefined)

        return {
          id: requestId,
          object: 'chat.completion',
          created: Math.floor(startedAt / 1000),
          model: normalizedModel,
          choices: [{
            index: 0,
            message: { role: 'assistant', content: result.text },
            finish_reason: 'stop'
          }],
          usage: {
            prompt_tokens: estimatedInputTokens,
            completion_tokens: outputTokens,
            total_tokens: totalTokens
          }
        }
      } catch (error) {
        reportProviderFailure('deepseek')
        await recordAiUsageLog({
          prisma: app.prisma,
          userId,
          provider: 'deepseek',
          model: normalizedModel,
          messages,
          scene: 'chat',
          source: 'gateway.chat',
          latencyMs: Date.now() - startedAt,
          status: 'error',
          errorMessage: (error as Error).message,
          metadata: { apiKeyId: apiKeyRecord.id }
        }).catch(() => undefined)

        reply.code(500).send({
          error: { message: (error as Error).message, type: 'server_error', code: 'internal_error' }
        })
      } finally {
        releaseConcurrencySlot(userId)
      }
    }
  })
}
