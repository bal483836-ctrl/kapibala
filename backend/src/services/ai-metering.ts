import type { Prisma, PrismaClient } from '@prisma/client'
import { env } from '../config/index.js'
import { normalizeModelId, type ChatMessage } from './ai.js'

type AiUsageStatus = 'success' | 'error'

type MessageLike = Pick<ChatMessage, 'content'>

export interface RecordAiUsageInput {
  prisma: PrismaClient
  userId?: string | null
  provider: string
  model: string
  messages?: MessageLike[]
  promptText?: string
  responseText?: string
  scene?: string | null
  source?: string | null
  latencyMs?: number | null
  status?: AiUsageStatus
  errorMessage?: string | null
  metadata?: Prisma.InputJsonValue
}

function composePromptText(messages?: MessageLike[], promptText?: string): string {
  if (promptText) return promptText
  if (!messages?.length) return ''
  return messages.map((message) => message.content).join('\n')
}

export function estimateTextTokens(text = ''): number {
  const normalized = String(text || '')
  return normalized ? Math.max(1, Math.ceil(normalized.length / 4)) : 0
}

export function estimateMessagesTokens(messages: MessageLike[]): number {
  return estimateTextTokens(messages.map((message) => message.content).join('\n'))
}

function getPricePerMillionCny(provider: string, model: string) {
  const normalizedProvider = String(provider || '').trim().toLowerCase()
  const normalizedModel = normalizeModelId(model)

  if (normalizedProvider === 'deepseek') {
    if (normalizedModel === 'deepseek-reasoner' || normalizedModel === 'deepseek-v4-pro') {
      return {
        input: env.AI_PRICE_DEEPSEEK_REASONER_INPUT_CNY_PER_MTOK,
        output: env.AI_PRICE_DEEPSEEK_REASONER_OUTPUT_CNY_PER_MTOK
      }
    }
    return {
      input: env.AI_PRICE_DEEPSEEK_CHAT_INPUT_CNY_PER_MTOK,
      output: env.AI_PRICE_DEEPSEEK_CHAT_OUTPUT_CNY_PER_MTOK
    }
  }

  if (normalizedProvider === 'kimi') {
    if (normalizedModel.includes('thinking')) {
      return {
        input: env.AI_PRICE_KIMI_THINKING_INPUT_CNY_PER_MTOK,
        output: env.AI_PRICE_KIMI_THINKING_OUTPUT_CNY_PER_MTOK
      }
    }
    return {
      input: env.AI_PRICE_KIMI_INPUT_CNY_PER_MTOK,
      output: env.AI_PRICE_KIMI_OUTPUT_CNY_PER_MTOK
    }
  }

  return { input: 0, output: 0 }
}

export function estimateAiCostCny(provider: string, model: string, inputTokens: number, outputTokens: number): number {
  const pricing = getPricePerMillionCny(provider, model)
  const cost = (pricing.input * inputTokens + pricing.output * outputTokens) / 1_000_000
  return Number(cost.toFixed(4))
}

async function findActiveApiKey(prisma: PrismaClient, userId: string, provider: string) {
  return prisma.apiKey.findFirst({
    where: {
      userId,
      provider,
      enabled: true,
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: new Date() } }
      ]
    },
    orderBy: [
      { createdAt: 'asc' }
    ]
  })
}

export async function assertUserAiQuotaAvailable(
  prisma: PrismaClient,
  userId: string | null | undefined,
  provider: string,
  estimatedTokens: number
) {
  if (!userId) {
    throw new Error('请先登录后再使用 AI 功能。')
  }
  if (estimatedTokens <= 0) return null

  // 先尝试查找匹配 provider 的 Key，找不到则查找任意启用的 Key
  let apiKey = await findActiveApiKey(prisma, userId, provider)
  if (!apiKey) {
    apiKey = await prisma.apiKey.findFirst({
      where: {
        userId,
        enabled: true,
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: new Date() } }
        ]
      },
      orderBy: [{ createdAt: 'asc' }]
    })
  }
  if (!apiKey) {
    throw new Error('请先在「我的 > API 中心」创建一个 API Key 后再使用 AI 功能。')
  }

  if (!apiKey.unlimitedQuota && apiKey.quotaTokens > 0n && apiKey.usedTokens + BigInt(estimatedTokens) > apiKey.quotaTokens) {
    throw new Error('当前 AI Token 配额不足，请在钱包中扩容或调整可用密钥后重试。')
  }

  return apiKey
}

export async function commitUserAiQuotaUsage(
  prisma: PrismaClient,
  userId: string | null | undefined,
  provider: string,
  totalTokens: number
) {
  if (!userId || totalTokens <= 0) return null

  // 先尝试查找匹配 provider 的 Key，找不到则查找任意启用的 Key
  let apiKey = await findActiveApiKey(prisma, userId, provider)
  if (!apiKey) {
    apiKey = await prisma.apiKey.findFirst({
      where: {
        userId,
        enabled: true,
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: new Date() } }
        ]
      },
      orderBy: [{ createdAt: 'asc' }]
    })
  }
  if (!apiKey) return null

  const delta = BigInt(totalTokens)
  if (!apiKey.unlimitedQuota && apiKey.quotaTokens > 0n && apiKey.usedTokens + delta > apiKey.quotaTokens) {
    // 配额不足时仍然记录用量（不抛错，因为调用已完成）
  }

  return prisma.apiKey.update({
    where: { id: apiKey.id },
    data: {
      usedTokens: { increment: delta },
      lastUsedAt: new Date()
    }
  })
}

export async function recordAiUsageLog(input: RecordAiUsageInput) {
  if (!input.userId) return null

  const promptText = composePromptText(input.messages, input.promptText)
  const responseText = String(input.responseText || '')
  const inputTokens = estimateTextTokens(promptText)
  const outputTokens = estimateTextTokens(responseText)
  const totalTokens = inputTokens + outputTokens
  const costCny = estimateAiCostCny(input.provider, input.model, inputTokens, outputTokens)

  return input.prisma.aiUsage.create({
    data: {
      userId: input.userId,
      provider: String(input.provider || '').trim().toLowerCase(),
      model: normalizeModelId(input.model) || String(input.model || '').trim(),
      inputTokens,
      outputTokens,
      totalTokens,
      requestChars: promptText.length,
      responseChars: responseText.length,
      latencyMs: input.latencyMs ?? null,
      costCny,
      scene: input.scene || null,
      source: input.source || null,
      status: input.status || 'success',
      errorMessage: input.errorMessage ? String(input.errorMessage).slice(0, 500) : null,
      metadata: input.metadata ?? undefined
    }
  })
}
