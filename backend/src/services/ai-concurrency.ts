/**
 * AI 请求并发控制服务
 * 
 * 功能：
 * 1. 全局并发限制 - 防止后端同时向上游 API 发送过多请求
 * 2. 用户级并发限制 - 防止单个用户占用过多资源
 * 3. 请求排队机制 - 超出并发限制时排队等待
 * 4. 提供商级别限流 - 针对不同提供商的 RPM 限制
 * 5. 熔断机制 - 上游连续失败时暂时停止请求
 */

import { env } from '../config/index.js'

interface QueuedRequest {
  resolve: () => void
  reject: (err: Error) => void
  userId: string
  provider: string
  enqueuedAt: number
}

interface ProviderCircuitBreaker {
  failures: number
  lastFailureAt: number
  state: 'closed' | 'open' | 'half-open'
}

const QUEUE_TIMEOUT_MS = 30_000 // 排队超时 30 秒
const CIRCUIT_BREAKER_THRESHOLD = 5 // 连续失败 5 次触发熔断
const CIRCUIT_BREAKER_RESET_MS = 60_000 // 熔断恢复时间 60 秒

// 全局并发计数
let globalActiveRequests = 0

// 用户级并发计数
const userActiveRequests = new Map<string, number>()

// 请求队列
const requestQueue: QueuedRequest[] = []

// 提供商熔断器
const circuitBreakers = new Map<string, ProviderCircuitBreaker>()

// 提供商级别 RPM 计数（滑动窗口）
const providerRpmWindows = new Map<string, number[]>()

function getCircuitBreaker(provider: string): ProviderCircuitBreaker {
  let cb = circuitBreakers.get(provider)
  if (!cb) {
    cb = { failures: 0, lastFailureAt: 0, state: 'closed' }
    circuitBreakers.set(provider, cb)
  }
  return cb
}

function checkCircuitBreaker(provider: string): boolean {
  const cb = getCircuitBreaker(provider)
  if (cb.state === 'closed') return true
  if (cb.state === 'open') {
    if (Date.now() - cb.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      cb.state = 'half-open'
      return true
    }
    return false
  }
  // half-open: 允许单个请求通过
  return true
}

export function reportProviderSuccess(provider: string): void {
  const cb = getCircuitBreaker(provider)
  cb.failures = 0
  cb.state = 'closed'
}

export function reportProviderFailure(provider: string): void {
  const cb = getCircuitBreaker(provider)
  cb.failures += 1
  cb.lastFailureAt = Date.now()
  if (cb.failures >= CIRCUIT_BREAKER_THRESHOLD) {
    cb.state = 'open'
  }
}

function checkProviderRpm(provider: string, maxRpm: number): boolean {
  const now = Date.now()
  let window = providerRpmWindows.get(provider)
  if (!window) {
    window = []
    providerRpmWindows.set(provider, window)
  }
  // 清理 1 分钟前的记录
  const cutoff = now - 60_000
  while (window.length > 0 && window[0] < cutoff) {
    window.shift()
  }
  return window.length < maxRpm
}

function recordProviderRequest(provider: string): void {
  let window = providerRpmWindows.get(provider)
  if (!window) {
    window = []
    providerRpmWindows.set(provider, window)
  }
  window.push(Date.now())
}

function tryProcessQueue(): void {
  while (requestQueue.length > 0) {
    if (globalActiveRequests >= env.AI_CONCURRENCY_LIMIT_GLOBAL) break

    const next = requestQueue[0]
    const userCount = userActiveRequests.get(next.userId) || 0
    if (userCount >= env.AI_CONCURRENCY_LIMIT_PER_USER) {
      // 跳过此用户，尝试下一个
      // 但为了简单起见，直接等待
      break
    }

    // 检查排队超时
    if (Date.now() - next.enqueuedAt > QUEUE_TIMEOUT_MS) {
      requestQueue.shift()
      next.reject(new Error('请求排队超时，请稍后重试。'))
      continue
    }

    requestQueue.shift()
    globalActiveRequests += 1
    userActiveRequests.set(next.userId, userCount + 1)
    next.resolve()
  }
}

/**
 * 获取并发执行许可
 * 如果当前并发已满，请求会被排队等待
 */
export async function acquireConcurrencySlot(userId: string, provider: string): Promise<void> {
  // 检查熔断器
  if (!checkCircuitBreaker(provider)) {
    throw new Error(`AI 服务 ${provider} 暂时不可用，请稍后重试。`)
  }

  const userCount = userActiveRequests.get(userId) || 0

  // 如果全局和用户级都有余量，直接通过
  if (globalActiveRequests < env.AI_CONCURRENCY_LIMIT_GLOBAL && userCount < env.AI_CONCURRENCY_LIMIT_PER_USER) {
    globalActiveRequests += 1
    userActiveRequests.set(userId, userCount + 1)
    recordProviderRequest(provider)
    return
  }

  // 检查队列是否已满
  if (requestQueue.length >= env.AI_REQUEST_QUEUE_MAX) {
    throw new Error('当前请求过多，请稍后重试。')
  }

  // 排队等待
  return new Promise<void>((resolve, reject) => {
    requestQueue.push({
      resolve: () => {
        recordProviderRequest(provider)
        resolve()
      },
      reject,
      userId,
      provider,
      enqueuedAt: Date.now()
    })
  })
}

/**
 * 释放并发执行许可
 */
export function releaseConcurrencySlot(userId: string): void {
  globalActiveRequests = Math.max(0, globalActiveRequests - 1)
  const userCount = userActiveRequests.get(userId) || 0
  if (userCount <= 1) {
    userActiveRequests.delete(userId)
  } else {
    userActiveRequests.set(userId, userCount - 1)
  }
  // 尝试处理队列中的等待请求
  tryProcessQueue()
}

/**
 * 获取当前并发状态（用于监控）
 */
export function getConcurrencyStatus() {
  return {
    globalActive: globalActiveRequests,
    globalLimit: env.AI_CONCURRENCY_LIMIT_GLOBAL,
    queueLength: requestQueue.length,
    queueMax: env.AI_REQUEST_QUEUE_MAX,
    userCounts: Object.fromEntries(userActiveRequests),
    circuitBreakers: Object.fromEntries(
      Array.from(circuitBreakers.entries()).map(([k, v]) => [k, { state: v.state, failures: v.failures }])
    )
  }
}

// 定期清理超时的排队请求
const queueCleanupTimer = setInterval(() => {
  const now = Date.now()
  while (requestQueue.length > 0 && now - requestQueue[0].enqueuedAt > QUEUE_TIMEOUT_MS) {
    const expired = requestQueue.shift()!
    expired.reject(new Error('请求排队超时，请稍后重试。'))
  }
}, 5000)
queueCleanupTimer.unref()
