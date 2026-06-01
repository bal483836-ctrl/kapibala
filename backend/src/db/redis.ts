import { Redis } from 'ioredis'
import { env } from '../config/index.js'

/**
 * Redis 连接配置 — 长期运行加固
 * - maxRetriesPerRequest: 提到 20（默认值），避免短暂抖动直接失败命中熔断
 * - retryStrategy: 断连后自动重连策略（指数退避，最大 5s）
 * - reconnectOnError: 特定错误时主动重连
 * - keepAlive: 30s TCP keepalive，防止云上中间设备砍掉空闲连接（idle timeout）
 * - connectTimeout: 10s 内必须握手成功，避免 DNS / 网络异常导致永久挂起
 */
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 20,
  enableReadyCheck: true,
  lazyConnect: false,
  keepAlive: 30000,
  connectTimeout: 10000,
  retryStrategy(times) {
    const delay = Math.min(times * 200, 5000)
    return delay
  },
  reconnectOnError(err) {
    const targetErrors = ['READONLY', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE']
    return targetErrors.some(e => err.message.includes(e))
  }
})

export const pubRedis = redis.duplicate()
export const subRedis = redis.duplicate()

/** Redis 连接状态标记 */
let redisReady = true
redis.on('ready', () => { redisReady = true })
redis.on('error', (err: Error) => {
  console.error('[redis]', err.message)
  redisReady = false
})
redis.on('close', () => { redisReady = false })
redis.on('reconnecting', () => { redisReady = false })

/** 检查 Redis 是否可用 */
export function isRedisReady(): boolean {
  return redisReady && redis.status === 'ready'
}

/**
 * 安全的缓存读取 — Redis 不可用时返回 null（降级为无缓存）
 */
export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!isRedisReady()) return null
  try {
    const v = await redis.get(key)
    return v ? (JSON.parse(v) as T) : null
  } catch (err) {
    console.error('[redis:cacheGet]', (err as Error).message)
    return null
  }
}

/**
 * 安全的缓存写入 — Redis 不可用时静默跳过
 */
export async function cacheSet<T>(key: string, value: T, ttl = 60): Promise<void> {
  if (!isRedisReady()) return
  try {
    await redis.set(key, JSON.stringify(value), 'EX', ttl)
  } catch (err) {
    console.error('[redis:cacheSet]', (err as Error).message)
  }
}

/**
 * 安全的缓存删除 — Redis 不可用时静默跳过
 */
export async function cacheDel(...keys: string[]): Promise<void> {
  if (!isRedisReady() || keys.length === 0) return
  try {
    await redis.del(...keys)
  } catch (err) {
    console.error('[redis:cacheDel]', (err as Error).message)
  }
}

/**
 * 速率限制检查 — Redis 不可用时默认放行（降级为不限速）
 */
export async function rateLimitCheck(key: string, limit: number, windowSec: number) {
  if (!isRedisReady()) return { allowed: true, current: 0 }
  try {
    const current = await redis.incr(key)
    if (current === 1) await redis.expire(key, windowSec)
    return { allowed: current <= limit, current }
  } catch (err) {
    console.error('[redis:rateLimitCheck]', (err as Error).message)
    return { allowed: true, current: 0 }
  }
}
