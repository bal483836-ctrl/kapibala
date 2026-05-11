import { redis } from '../db/redis.js'

/**
 * Per-user, per-scene daily AI rate limiting.
 *
 * Uses Redis INCR with daily TTL. Cheap (1 round-trip), deterministic reset
 * at midnight UTC, and survives API restarts. Anonymous users are bucketed by IP.
 *
 * Defaults are conservative enough to deter abuse while leaving normal authoring
 * unaffected. Tune via env if commercial tier needs more headroom.
 */

export type AiRateLimitScene = 'chat' | 'ghost' | 'inline'

const DAILY_LIMITS: Record<AiRateLimitScene, { authenticated: number; anonymous: number }> = {
  // Chat: deliberate user prompts, typically a few dozen/day
  chat:   { authenticated: 200, anonymous: 20 },
  // Ghost: ambient autocomplete, fires often as user types — generous cap
  ghost:  { authenticated: 800, anonymous: 60 },
  // Inline: cursor-driven rewrite, mid-frequency
  inline: { authenticated: 400, anonymous: 40 }
}

function getBucketKey(scene: AiRateLimitScene, principal: string): string {
  // YYYY-MM-DD bucket; key auto-expires so no cleanup needed
  const day = new Date().toISOString().slice(0, 10)
  return `ai:rl:${scene}:${day}:${principal}`
}

function getLimit(scene: AiRateLimitScene, authenticated: boolean): number {
  const config = DAILY_LIMITS[scene]
  return authenticated ? config.authenticated : config.anonymous
}

export class AiRateLimitError extends Error {
  readonly code = 'AI_RATE_LIMIT'
  readonly statusCode = 429
  constructor(
    public readonly scene: AiRateLimitScene,
    public readonly limit: number,
    public readonly retryAfterSeconds: number
  ) {
    super(`AI ${scene} 每日额度已用尽（${limit}次/天），请明日再试或升级套餐`)
  }
}

/**
 * Increment usage counter; throws if over daily limit.
 * Call BEFORE invoking the AI provider so we don't bill failed quota checks.
 */
export async function enforceAiRateLimit(
  scene: AiRateLimitScene,
  userId: string | null | undefined,
  fallbackIp?: string
): Promise<{ count: number; limit: number }> {
  const authenticated = Boolean(userId)
  const principal = userId || `ip:${fallbackIp || 'unknown'}`
  const limit = getLimit(scene, authenticated)
  const key = getBucketKey(scene, principal)

  // Single round-trip: INCR + EXPIRE (NX to avoid extending on every hit)
  const pipeline = redis.multi()
  pipeline.incr(key)
  pipeline.expire(key, 86400, 'NX')
  const results = await pipeline.exec()

  const count = Number(results?.[0]?.[1] ?? 0)
  if (count > limit) {
    const ttl = await redis.ttl(key).catch(() => 3600)
    throw new AiRateLimitError(scene, limit, Math.max(60, ttl))
  }
  return { count, limit }
}

/** Read-only query: get current usage without incrementing. */
export async function getAiRateLimitUsage(
  scene: AiRateLimitScene,
  userId: string | null | undefined,
  fallbackIp?: string
): Promise<{ count: number; limit: number; remaining: number }> {
  const authenticated = Boolean(userId)
  const principal = userId || `ip:${fallbackIp || 'unknown'}`
  const limit = getLimit(scene, authenticated)
  const key = getBucketKey(scene, principal)
  const raw = await redis.get(key).catch(() => null)
  const count = raw ? Number(raw) : 0
  return { count, limit, remaining: Math.max(0, limit - count) }
}
