import type { Prisma, PrismaClient } from '@prisma/client'
import crypto from 'node:crypto'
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

/** 平台服务费率 */
const PLATFORM_SERVICE_FEE_RATE = 0.05

/** 免费额度 Tokens (0.1M = 100,000) */
const FREE_QUOTA_TOKENS = 100_000

/* ── 系统级 Key 自动派发 ── */

function generateSystemKey(): { raw: string; prefix: string; keyHash: string } {
  const raw = 'kpbl_sys_' + crypto.randomBytes(24).toString('base64url')
  const prefix = raw.slice(0, 14) + '...'
  const keyHash = crypto.createHash('sha256').update(raw).digest('hex')
  return { raw, prefix, keyHash }
}

/**
 * 为用户自动创建一条平台系统级 API Key（用户不可见），
 * 注入 FREE_QUOTA_TOKENS 作为初始免费额度。
 */
async function provisionSystemKey(prisma: PrismaClient, userId: string) {
  const { prefix, keyHash } = generateSystemKey()
  return prisma.apiKey.create({
    data: {
      userId,
      name: 'Platform Default',
      prefix,
      keyHash,
      provider: 'platform',
      groupName: '__system__',
      quotaTokens: BigInt(FREE_QUOTA_TOKENS),
      usedTokens: BigInt(0),
      unlimitedQuota: false,
      enabled: true
    }
  })
}

/* ── 查找可用 Key（优先匹配 provider，其次任意启用的 Key） ── */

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

async function findAnyActiveApiKey(prisma: PrismaClient, userId: string) {
  return prisma.apiKey.findFirst({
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

/* ── 钱包余额检查与扣费 ── */

async function getOrCreateWallet(prisma: PrismaClient, userId: string) {
  let wallet = await prisma.wallet.findUnique({ where: { userId } })
  if (!wallet) {
    wallet = await prisma.wallet.create({ data: { userId } })
  }
  return wallet
}

/**
 * 从钱包扣费（含 5% 平台服务费），并生成交易流水。
 * @returns 实际扣费金额（含服务费）
 */
async function chargeWallet(
  prisma: PrismaClient,
  userId: string,
  baseCostCny: number,
  description: string
): Promise<number> {
  const totalCost = Number((baseCostCny * (1 + PLATFORM_SERVICE_FEE_RATE)).toFixed(4))
  if (totalCost <= 0) return 0

  // 余额校验放进事务内，避免并发调用 AI 时发生 TOCTOU 双扣
  await prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    })
    const available = Number(wallet.cashCny) - Number(wallet.frozenCny)
    if (available < totalCost) {
      throw new Error(
        `AI 免费额度已用完，当前钱包余额不足（需 ¥${totalCost.toFixed(4)}，可用 ¥${available.toFixed(2)}）。请前往「钱包」充值后继续使用。`
      )
    }
    await tx.wallet.update({
      where: { userId },
      data: { cashCny: { decrement: totalCost } }
    })
    await tx.transaction.create({
      data: {
        userId,
        kind: 'BUY', // AI_CONSUME 在下一期 Schema 迁移后替换
        amount: -totalCost,
        status: 'SUCCESS',
        description,
        metadata: {
          type: 'ai_consume',
          baseCost: baseCostCny,
          serviceFeeRate: PLATFORM_SERVICE_FEE_RATE,
          totalCost
        }
      }
    })
  })

  return totalCost
}

/* ── 公开 API ── */

/**
 * 调用方未携带有效 JWT 时由 assertUserAiQuotaAvailable 抛出。
 * 路由层应识别此类错误并以 401 + 结构化 code 返回（HTTP）/ 发送 SSE 错误事件附带 code，
 * 便于前端区分"配置/网络故障"与"需要登录"，引导用户进入登录流程。
 */
export class AiAuthRequiredError extends Error {
  readonly code = 'AI_AUTH_REQUIRED'
  readonly statusCode = 401
  constructor(message = '请先登录后再使用 AI 功能。') {
    super(message)
  }
}

export async function assertUserAiQuotaAvailable(
  prisma: PrismaClient,
  userId: string | null | undefined,
  provider: string,
  estimatedTokens: number
) {
  if (!userId) {
    throw new AiAuthRequiredError()
  }
  if (estimatedTokens <= 0) return null

  // 先尝试查找匹配 provider 的 Key，找不到则查找任意启用的 Key
  let apiKey = await findActiveApiKey(prisma, userId, provider)
  if (!apiKey) {
    apiKey = await findAnyActiveApiKey(prisma, userId)
  }

  // 如果用户没有任何 Key，自动为其创建系统级 Key（免费额度）
  if (!apiKey) {
    apiKey = await provisionSystemKey(prisma, userId)
  }

  // 无限额度直接通过
  if (apiKey.unlimitedQuota) return apiKey

  // 检查免费额度是否足够
  const remaining = Number(apiKey.quotaTokens) - Number(apiKey.usedTokens)
  if (remaining >= estimatedTokens) {
    // 免费额度足够
    return apiKey
  }

  // 免费额度不足，需要从钱包扣费 —— 预检钱包余额
  const wallet = await getOrCreateWallet(prisma, userId)
  const available = Number(wallet.cashCny) - Number(wallet.frozenCny)
  if (available <= 0) {
    throw new Error(
      `AI 免费额度已用完（${FREE_QUOTA_TOKENS.toLocaleString()} Tokens），钱包余额为 ¥0。请前往「钱包」充值后继续使用 AI 功能。`
    )
  }

  // 钱包有余额，允许通过（实际扣费在 commitUserAiQuotaUsage 中执行）
  return apiKey
}

export async function commitUserAiQuotaUsage(
  prisma: PrismaClient,
  userId: string | null | undefined,
  provider: string,
  totalTokens: number
) {
  if (!userId || totalTokens <= 0) return null

  // 查找用户的 Key
  let apiKey = await findActiveApiKey(prisma, userId, provider)
  if (!apiKey) {
    apiKey = await findAnyActiveApiKey(prisma, userId)
  }
  if (!apiKey) return null

  const delta = BigInt(totalTokens)

  // 无限额度：直接累加用量
  if (apiKey.unlimitedQuota) {
    return prisma.apiKey.update({
      where: { id: apiKey.id },
      data: {
        usedTokens: { increment: delta },
        lastUsedAt: new Date()
      }
    })
  }

  const remaining = Number(apiKey.quotaTokens) - Number(apiKey.usedTokens)

  if (remaining >= totalTokens) {
    // 仍在免费额度内：直接扣减 Token 额度
    return prisma.apiKey.update({
      where: { id: apiKey.id },
      data: {
        usedTokens: { increment: delta },
        lastUsedAt: new Date()
      }
    })
  }

  // 超出免费额度：计算超出部分的费用，从钱包扣除
  const overflowTokens = totalTokens - Math.max(0, remaining)
  const baseCost = estimateAiCostCny(provider, 'deepseek-chat', overflowTokens, 0)

  // 累加 Key 用量（记录总消耗）
  await prisma.apiKey.update({
    where: { id: apiKey.id },
    data: {
      usedTokens: { increment: delta },
      lastUsedAt: new Date()
    }
  })

  // 从钱包扣费（含 5% 服务费）
  if (baseCost > 0) {
    try {
      await chargeWallet(
        prisma,
        userId,
        baseCost,
        `AI 服务消费 ${overflowTokens.toLocaleString()} tokens（${provider}）`
      )
    } catch {
      // 扣费失败不阻断（调用已完成），但记录到 Key 的 lastErrorMessage
      await prisma.apiKey.update({
        where: { id: apiKey.id },
        data: { lastErrorMessage: '钱包余额不足，扣费失败' }
      })
    }
  }

  return apiKey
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
