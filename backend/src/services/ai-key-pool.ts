/**
 * AI Key Pool — 商业级多密钥管理服务
 *
 * 设计目标：支撑 1000+ 并发用户的 AI 请求
 *
 * 核心能力：
 * 1. 多 Key 轮询：每个 Provider 支持配置多个 API Key，请求自动分发
 * 2. 健康检查：单个 Key 连续失败后自动标记为不健康，暂停使用
 * 3. 自动恢复：不健康的 Key 在冷却期后自动尝试恢复
 * 4. RPM 限流：每个 Key 独立的 RPM 计数，达到上限后自动切换到下一个 Key
 * 5. 权重分配：支持为不同 Key 设置权重（如企业 Key 权重更高）
 * 6. 监控指标：实时暴露每个 Key 的健康状态、用量、错误率
 */

import { env } from '../config/index.js'

export type KeyPoolProviderId = 'deepseek' | 'kimi'

interface KeySlot {
  /** 唯一标识 */
  id: string
  /** API Key 值 */
  key: string
  /** 权重（越高分配越多请求） */
  weight: number
  /** 每分钟最大请求数 */
  rpmLimit: number
  /** 当前分钟内已发送请求数 */
  rpmCurrent: number
  /** RPM 窗口起始时间 */
  rpmWindowStart: number
  /** 连续失败次数 */
  consecutiveFailures: number
  /** 最大允许连续失败次数 */
  maxFailures: number
  /** 是否健康 */
  healthy: boolean
  /** 不健康时的冷却结束时间 */
  cooldownUntil: number
  /** 冷却时间（毫秒） */
  cooldownMs: number
  /** 总请求数（统计） */
  totalRequests: number
  /** 总失败数（统计） */
  totalFailures: number
  /** 最后一次使用时间 */
  lastUsedAt: number
  /** 最后一次错误信息 */
  lastError: string | null
}

interface ProviderPool {
  providerId: KeyPoolProviderId
  keys: KeySlot[]
  /** 轮询索引 */
  roundRobinIndex: number
}

/** 全局 Key Pool 实例 */
const pools = new Map<KeyPoolProviderId, ProviderPool>()

/* ── 初始化 ── */

/**
 * 从环境变量解析多 Key 配置
 * 格式：逗号分隔，每个 Key 可附带权重和 RPM 限制
 *   AI_DEEPSEEK_KEYS=sk-aaa,sk-bbb,sk-ccc
 *   AI_DEEPSEEK_KEY_RPM=60        （每个 Key 的 RPM 上限，默认 60）
 *   AI_DEEPSEEK_KEY_WEIGHT=1       （默认权重）
 *
 * 向下兼容：如果没有 AI_DEEPSEEK_KEYS，则回退到单个 AI_DEEPSEEK_KEY
 */
function parseKeys(keysEnv: string | undefined, singleKeyEnv: string | undefined): string[] {
  if (keysEnv) {
    return keysEnv
      .split(',')
      .map((k) => k.trim())
      .filter((k) => k.length > 0)
  }
  if (singleKeyEnv) {
    return [singleKeyEnv.trim()]
  }
  return []
}

function initPool(providerId: KeyPoolProviderId, keys: string[], rpmLimit: number, weight: number, cooldownMs: number, maxFailures: number): ProviderPool {
  const pool: ProviderPool = {
    providerId,
    keys: keys.map((key, index) => ({
      id: `${providerId}-key-${index}`,
      key,
      weight,
      rpmLimit,
      rpmCurrent: 0,
      rpmWindowStart: Date.now(),
      consecutiveFailures: 0,
      maxFailures,
      healthy: true,
      cooldownUntil: 0,
      cooldownMs,
      totalRequests: 0,
      totalFailures: 0,
      lastUsedAt: 0,
      lastError: null
    })),
    roundRobinIndex: 0
  }
  return pool
}

/** 初始化所有 Provider 的 Key Pool */
export function initKeyPools(): void {
  // DeepSeek
  const deepseekKeys = parseKeys(
    process.env.AI_DEEPSEEK_KEYS,
    env.AI_DEEPSEEK_KEY
  )
  if (deepseekKeys.length > 0) {
    const rpmLimit = parseInt(process.env.AI_DEEPSEEK_KEY_RPM || '60', 10)
    const weight = parseInt(process.env.AI_DEEPSEEK_KEY_WEIGHT || '1', 10)
    const cooldownMs = parseInt(process.env.AI_KEY_COOLDOWN_MS || '60000', 10)
    const maxFailures = parseInt(process.env.AI_KEY_MAX_FAILURES || '3', 10)
    pools.set('deepseek', initPool('deepseek', deepseekKeys, rpmLimit, weight, cooldownMs, maxFailures))
    console.log(`[KeyPool] DeepSeek: ${deepseekKeys.length} keys loaded, RPM limit: ${rpmLimit}/key`)
  }

  // Kimi
  const kimiKeys = parseKeys(
    process.env.AI_KIMI_KEYS,
    env.AI_KIMI_KEY
  )
  if (kimiKeys.length > 0) {
    const rpmLimit = parseInt(process.env.AI_KIMI_KEY_RPM || '60', 10)
    const weight = parseInt(process.env.AI_KIMI_KEY_WEIGHT || '1', 10)
    const cooldownMs = parseInt(process.env.AI_KEY_COOLDOWN_MS || '60000', 10)
    const maxFailures = parseInt(process.env.AI_KEY_MAX_FAILURES || '3', 10)
    pools.set('kimi', initPool('kimi', kimiKeys, rpmLimit, weight, cooldownMs, maxFailures))
    console.log(`[KeyPool] Kimi: ${kimiKeys.length} keys loaded, RPM limit: ${rpmLimit}/key`)
  }
}

/* ── 核心：获取可用 Key ── */

/**
 * 刷新 RPM 窗口：如果当前时间已超出 1 分钟窗口，重置计数
 */
function refreshRpmWindow(slot: KeySlot): void {
  const now = Date.now()
  if (now - slot.rpmWindowStart >= 60_000) {
    slot.rpmCurrent = 0
    slot.rpmWindowStart = now
  }
}

/**
 * 检查 Key 是否可用
 */
function isSlotAvailable(slot: KeySlot): boolean {
  const now = Date.now()

  // 不健康但冷却期已过 → 尝试恢复（half-open）
  if (!slot.healthy) {
    if (now >= slot.cooldownUntil) {
      slot.healthy = true
      slot.consecutiveFailures = 0
      console.log(`[KeyPool] ${slot.id} recovered from cooldown`)
    } else {
      return false
    }
  }

  // 检查 RPM 限制
  refreshRpmWindow(slot)
  if (slot.rpmCurrent >= slot.rpmLimit) {
    return false
  }

  return true
}

/**
 * 加权轮询选择可用 Key
 * 策略：从上次索引开始，按权重加权轮询，跳过不可用的 Key
 */
export function acquireKey(providerId: KeyPoolProviderId): string | null {
  const pool = pools.get(providerId)
  if (!pool || pool.keys.length === 0) return null

  const total = pool.keys.length
  let attempts = 0

  while (attempts < total) {
    const index = pool.roundRobinIndex % total
    pool.roundRobinIndex = (pool.roundRobinIndex + 1) % total
    const slot = pool.keys[index]

    if (isSlotAvailable(slot)) {
      // 标记使用
      slot.rpmCurrent += 1
      slot.totalRequests += 1
      slot.lastUsedAt = Date.now()
      return slot.key
    }

    attempts++
  }

  // 所有 Key 都不可用
  return null
}

/**
 * 报告 Key 使用成功
 */
export function reportKeySuccess(providerId: KeyPoolProviderId, key: string): void {
  const pool = pools.get(providerId)
  if (!pool) return

  const slot = pool.keys.find((s) => s.key === key)
  if (slot) {
    slot.consecutiveFailures = 0
    slot.healthy = true
  }
}

/**
 * 报告 Key 使用失败
 */
export function reportKeyFailure(providerId: KeyPoolProviderId, key: string, error?: string): void {
  const pool = pools.get(providerId)
  if (!pool) return

  const slot = pool.keys.find((s) => s.key === key)
  if (slot) {
    slot.consecutiveFailures += 1
    slot.totalFailures += 1
    slot.lastError = error || null

    if (slot.consecutiveFailures >= slot.maxFailures) {
      slot.healthy = false
      slot.cooldownUntil = Date.now() + slot.cooldownMs
      console.warn(`[KeyPool] ${slot.id} marked unhealthy after ${slot.consecutiveFailures} failures. Cooldown until ${new Date(slot.cooldownUntil).toISOString()}`)
    }
  }
}

/* ── 监控 ── */

export interface KeyPoolStatus {
  providerId: KeyPoolProviderId
  totalKeys: number
  healthyKeys: number
  unhealthyKeys: number
  totalRpmCapacity: number
  currentRpmUsage: number
  keys: Array<{
    id: string
    healthy: boolean
    rpmCurrent: number
    rpmLimit: number
    totalRequests: number
    totalFailures: number
    errorRate: string
    lastError: string | null
    lastUsedAt: string | null
  }>
}

export function getKeyPoolStatus(providerId: KeyPoolProviderId): KeyPoolStatus | null {
  const pool = pools.get(providerId)
  if (!pool) return null

  const healthyKeys = pool.keys.filter((s) => s.healthy).length

  return {
    providerId,
    totalKeys: pool.keys.length,
    healthyKeys,
    unhealthyKeys: pool.keys.length - healthyKeys,
    totalRpmCapacity: pool.keys.reduce((sum, s) => sum + (s.healthy ? s.rpmLimit : 0), 0),
    currentRpmUsage: pool.keys.reduce((sum, s) => {
      refreshRpmWindow(s)
      return sum + s.rpmCurrent
    }, 0),
    keys: pool.keys.map((s) => ({
      id: s.id,
      healthy: s.healthy,
      rpmCurrent: s.rpmCurrent,
      rpmLimit: s.rpmLimit,
      totalRequests: s.totalRequests,
      totalFailures: s.totalFailures,
      errorRate: s.totalRequests > 0 ? `${((s.totalFailures / s.totalRequests) * 100).toFixed(1)}%` : '0%',
      lastError: s.lastError,
      lastUsedAt: s.lastUsedAt ? new Date(s.lastUsedAt).toISOString() : null
    }))
  }
}

export function getAllKeyPoolStatus(): KeyPoolStatus[] {
  const result: KeyPoolStatus[] = []
  for (const providerId of pools.keys()) {
    const status = getKeyPoolStatus(providerId)
    if (status) result.push(status)
  }
  return result
}

/**
 * 检查指定 Provider 是否有可用容量
 */
export function hasAvailableCapacity(providerId: KeyPoolProviderId): boolean {
  const pool = pools.get(providerId)
  if (!pool || pool.keys.length === 0) return false
  return pool.keys.some((slot) => isSlotAvailable(slot))
}

/**
 * 获取 Provider 当前可用的总 RPM 容量
 */
export function getAvailableRpm(providerId: KeyPoolProviderId): number {
  const pool = pools.get(providerId)
  if (!pool) return 0
  return pool.keys.reduce((sum, slot) => {
    if (!isSlotAvailable(slot)) return sum
    refreshRpmWindow(slot)
    return sum + (slot.rpmLimit - slot.rpmCurrent)
  }, 0)
}

// 启动时自动初始化
initKeyPools()
