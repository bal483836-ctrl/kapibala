import { Redis } from 'ioredis'
import { env } from '../config/index.js'

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false
})

export const pubRedis = redis.duplicate()
export const subRedis = redis.duplicate()

redis.on('error', (err: Error) => console.error('[redis]', err.message))

export async function cacheGet<T>(key: string): Promise<T | null> {
  const v = await redis.get(key)
  return v ? (JSON.parse(v) as T) : null
}

export async function cacheSet<T>(key: string, value: T, ttl = 60): Promise<void> {
  await redis.set(key, JSON.stringify(value), 'EX', ttl)
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length) await redis.del(...keys)
}

export async function rateLimitCheck(key: string, limit: number, windowSec: number) {
  const current = await redis.incr(key)
  if (current === 1) await redis.expire(key, windowSec)
  return { allowed: current <= limit, current }
}
