import Fastify from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import compress from '@fastify/compress'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import sensible from '@fastify/sensible'
import jwt from '@fastify/jwt'
import websocket from '@fastify/websocket'
import staticPlugin from '@fastify/static'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { env, isProd } from './config/index.js'
import { prisma, shutdownPrisma } from './db/prisma.js'
import { redis } from './db/redis.js'

import { registerAuthRoutes } from './routes/auth.js'
import { registerUserRoutes } from './routes/user.js'
import { registerPostRoutes } from './routes/post.js'
import { registerNoteRoutes } from './routes/note.js'
import { registerResourceRoutes } from './routes/resources.js'
import { registerLearnRoutes } from './routes/learn.js'
import { registerCodeEnvRoutes } from './routes/code-env.js'
import { registerWalletRoutes } from './routes/wallet.js'
import { registerServiceRoutes } from './routes/services.js'
import { registerAiRoutes } from './routes/ai.js'
import { registerSearchRoutes } from './routes/search.js'
import { registerNotificationRoutes } from './routes/notification.js'
import { registerInboxRoutes } from './routes/inbox.js'
import { registerMessageCenterRoutes } from './routes/message-center.js'
import { registerUploadRoutes } from './routes/upload.js'
import { registerWsRoutes } from './routes/ws.js'
import { registerAdminRoutes, registerSiteConfigPublicRoutes, registerAdminMarketRoutes } from './routes/admin.js'
import { registerReportRoutes } from './routes/reports.js'
import { registerColumnRoutes } from './routes/column.js'
import { registerTrackRoutes } from './routes/track.js'
import { registerFeedbackRoutes } from './routes/feedback.js'
import { registerBookmarkRoutes } from './routes/bookmark.js'
import { registerRecommendationRoutes } from './routes/recommendation.js'
import { registerGatewayRoutes } from './routes/gateway.js'
import { registerScoreRecalcWorker } from './services/recommendation.js'
import { startNoteNotificationConsumer, stopNoteNotificationConsumer } from './services/note-notification-consumer.js'
import { startNoteAuditConsumer, stopNoteAuditConsumer } from './services/note-audit-consumer.js'
import { startNoteSearchProjectionConsumer, stopNoteSearchProjectionConsumer } from './services/note-search-projection-consumer.js'
import { startTrackWorker, stopTrackWorker, aggregateDailyMetrics, cleanupExpiredEvents } from './services/community-events.js'
import { closeNoteSideEffectQueue, createNoteSideEffectWorker } from './queue/note-side-effects.js'

function getPrismaRuntimeCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : undefined
}

function isPrismaSchemaNotReadyError(err: unknown) {
  const code = getPrismaRuntimeCode(err)
  return code === 'P2021' || code === 'P2022'
}

function isPrismaDatabaseUnavailableError(err: unknown) {
  const code = getPrismaRuntimeCode(err)
  // P1000: auth failed, P1001: can't reach, P1002: timeout, P1003: not exist
  // P1008: operations timed out, P1017: server closed connection
  // P2024: connection pool timeout
  return code === 'P1000' || code === 'P1001' || code === 'P1002' || code === 'P1003'
    || code === 'P1008' || code === 'P1017' || code === 'P2024'
}

function isRedisConnectionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : ''
  return msg.includes('ECONNREFUSED') || msg.includes('ECONNRESET')
    || msg.includes('ETIMEDOUT') || msg.includes('Connection is closed')
    || msg.includes('maxRetriesPerRequest')
}

function getErrorStatusCode(err: unknown) {
  if (typeof err !== 'object' || err === null || !('statusCode' in err)) return 500
  const statusCode = Number((err as { statusCode?: unknown }).statusCode)
  return Number.isInteger(statusCode) && statusCode >= 400 ? statusCode : 500
}

function getErrorMessage(err: unknown) {
  return typeof err === 'object' && err !== null && 'message' in err ? String((err as { message?: unknown }).message) : 'Error'
}

export async function buildApp() {
  let noteSideEffectWorker: ReturnType<typeof createNoteSideEffectWorker> | null = null

  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      transport: isProd ? undefined : { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } }
    },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: env.UPLOAD_MAX_BYTES
  })

  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } })
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
  const manusPreviewOrigin = /^https:\/\/(\d+)-[a-z0-9-]+\.us1\.manus\.computer$/i
  await app.register(cors, {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true)
        return
      }
      if (allowedOrigins.includes(origin) || manusPreviewOrigin.test(origin)) {
        callback(null, true)
        return
      }
      callback(null, false)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  })
  await app.register(compress, { global: true, threshold: 1024 })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: env.UPLOAD_MAX_BYTES } })
  await app.register(sensible)
  await app.register(jwt, { secret: env.JWT_SECRET, cookie: { cookieName: env.REFRESH_COOKIE_NAME, signed: false } })
  await app.register(websocket)
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW,
    redis,
    skipOnError: true,
    keyGenerator: (req) => req.headers['x-forwarded-for'] as string || req.ip
  })

  app.setErrorHandler((err, req, reply) => {
    if (isPrismaSchemaNotReadyError(err)) {
      req.log.error({ err }, 'database schema is not ready')
      return reply.code(503).send({
        code: 'DATABASE_SCHEMA_NOT_READY',
        message: '数据库结构尚未同步，请在 backend 执行 pnpm db:sync 后重启服务',
        action: 'cd backend && pnpm db:sync && pnpm dev'
      })
    }

    if (isPrismaDatabaseUnavailableError(err)) {
      req.log.error({ err }, 'database is unavailable')
      return reply.code(503).send({
        code: 'DATABASE_UNAVAILABLE',
        message: '数据库暂时不可用，请确认 PostgreSQL 已启动且 DATABASE_URL 配置正确'
      })
    }

    // Redis 连接错误降级处理
    if (isRedisConnectionError(err)) {
      req.log.warn({ err }, 'redis connection error, degrading gracefully')
      return reply.code(503).send({
        code: 'REDIS_UNAVAILABLE',
        message: '缓存服务暂时不可用，请稍后重试'
      })
    }

    // Zod 验证错误返回 400 而不是 500
    if (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as any).issues)) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: '请求参数验证失败',
        details: (err as any).issues
      })
    }

    const statusCode = getErrorStatusCode(err)
    const message = statusCode >= 500 ? 'Internal Server Error' : getErrorMessage(err)
    if (statusCode >= 500) req.log.error({ err }, 'request failed')
    return reply.code(statusCode).send({ message })
  })

  if (env.ENABLE_SWAGGER) {
    await app.register(swagger, {
      openapi: {
        info: { title: 'kapibala 社区 API', version: '1.0.0' },
        servers: [{ url: `http://localhost:${env.PORT}` }]
      }
    })
    await app.register(swaggerUi, { routePrefix: '/docs' })
  }

  if (env.SERVE_LOCAL_UPLOADS) {
    // Static uploads (for dev/no-S3 mode)
    const here = path.dirname(fileURLToPath(import.meta.url))
    await app.register(staticPlugin, {
      root: path.resolve(here, '..', env.UPLOAD_DIR),
      prefix: '/uploads/',
      decorateReply: false
    })
  }

  // Shared context
  app.decorate('prisma', prisma)
  app.decorate('redis', redis)

  // Auth helper
  app.decorate('authenticate', async function (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) {
    try {
      await request.jwtVerify()
    } catch {
      reply.code(401).send({ message: 'Unauthorized' })
    }
  })
  app.decorate('optionalAuth', async function (request: import('fastify').FastifyRequest) {
    try { await request.jwtVerify() } catch { /* continue */ }
  })

  // Health
  app.get('/health', async () => ({
    ok: true, ts: Date.now(), env: env.NODE_ENV
  }))
  app.get('/readyz', async () => {
    const [pg, rd] = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, redis.ping()])
    return {
      ok: pg.status === 'fulfilled' && rd.status === 'fulfilled',
      postgres: pg.status,
      redis: rd.status
    }
  })

  // Register API routes (all under /api prefix)
  await app.register(async (scoped) => {
    registerAuthRoutes(scoped)
    registerUserRoutes(scoped)
    registerPostRoutes(scoped)
    registerNoteRoutes(scoped)
    registerResourceRoutes(scoped)
    registerLearnRoutes(scoped)
    registerCodeEnvRoutes(scoped)
    registerWalletRoutes(scoped)
    registerServiceRoutes(scoped)
    registerAiRoutes(scoped)
    registerSearchRoutes(scoped)
    registerNotificationRoutes(scoped)
    registerInboxRoutes(scoped)
    registerMessageCenterRoutes(scoped)
    registerUploadRoutes(scoped)
    registerWsRoutes(scoped)
    registerAdminRoutes(scoped)
    registerAdminMarketRoutes(scoped)
    registerReportRoutes(scoped)
    registerColumnRoutes(scoped)
    registerTrackRoutes(scoped)
    registerFeedbackRoutes(scoped)
    registerBookmarkRoutes(scoped)
    registerRecommendationRoutes(scoped)
    registerSiteConfigPublicRoutes(scoped)
  }, { prefix: '/api' })

  // OpenAI-compatible API Gateway (外部用户通过 API Key 调用)
  await app.register(async (scoped) => {
    registerGatewayRoutes(scoped)
  })

  if (env.ENABLE_NOTE_SIDE_EFFECT_QUEUE && env.ENABLE_EMBEDDED_QUEUE_WORKER) {
    noteSideEffectWorker = createNoteSideEffectWorker()
    await noteSideEffectWorker.waitUntilReady()
  } else if (env.ENABLE_IN_PROCESS_NOTE_CONSUMERS) {
    await startNoteNotificationConsumer()
    await startNoteAuditConsumer()
    await startNoteSearchProjectionConsumer()
  }

  // 启动埋点 Worker（消费 Redis Stream 写入 PostgreSQL）
  await startTrackWorker().catch((err) => app.log.warn({ err }, 'track worker start failed'))

  // 启动推荐分数定时重算 Worker（每 5 分钟）
  registerScoreRecalcWorker(app)

  // 每小时运行一次日聚合（仅当到达凌晨 02:00 UTC 时）与过期清理
  const aggregationInterval = setInterval(() => {
    const now = new Date()
    if (now.getUTCHours() === 2 && now.getUTCMinutes() < 5) {
      aggregateDailyMetrics()
        .then((r) => app.log.info({ ...r }, 'daily metrics aggregated'))
        .catch((err) => app.log.warn({ err }, 'daily aggregation failed'))
      cleanupExpiredEvents()
        .then((r) => app.log.info({ ...r }, 'expired events cleaned'))
        .catch((err) => app.log.warn({ err }, 'cleanup failed'))
    }
  }, 5 * 60 * 1000)

  app.addHook('onClose', async () => {
    clearInterval(aggregationInterval)
    stopTrackWorker()
    if (noteSideEffectWorker) {
      await noteSideEffectWorker.close()
      await closeNoteSideEffectQueue()
    } else if (env.ENABLE_IN_PROCESS_NOTE_CONSUMERS) {
      await stopNoteNotificationConsumer()
      await stopNoteAuditConsumer()
      await stopNoteSearchProjectionConsumer()
    }
    await shutdownPrisma()
    await redis.quit()
  })

  return app
}

/**
 * 注册进程级错误兜底与优雅退出
 *
 * 为何必要：Node.js 15+ 默认会因 unhandledRejection 终止进程；只要后台任务里
 * 有一个 Promise 没 catch（AI 流、WebSocket、推荐重算 …），整个后端就会无声
 * 崩溃 — 表现为"长时间运行后突然挂掉，DB/Redis 连接全部断开"。这里集中拦截、
 * 仅记日志而不退出；同时确保 SIGTERM/SIGINT 触发 app.close() 释放数据库与
 * Redis 连接，避免反复重启后 PgBouncer 端积压半开连接耗尽连接池。
 */
export function installProcessSafetyNets(app: Awaited<ReturnType<typeof buildApp>>) {
  let shuttingDown = false

  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'unhandledRejection (kept alive)')
  })
  process.on('uncaughtException', (err) => {
    app.log.error({ err }, 'uncaughtException (kept alive)')
  })

  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) return
    shuttingDown = true
    app.log.info({ signal }, 'graceful shutdown started')
    try {
      // app.close() 会触发我们注册的 onClose hook：清理 interval、关闭 worker、
      // 断开 Prisma 与 Redis。设置 10s 上限避免卡死。
      await Promise.race([
        app.close(),
        new Promise((resolve) => setTimeout(resolve, 10_000).unref())
      ])
    } catch (err) {
      app.log.error({ err }, 'graceful shutdown error')
    } finally {
      process.exit(0)
    }
  }

  process.once('SIGTERM', (s) => { void shutdown(s) })
  process.once('SIGINT', (s) => { void shutdown(s) })
}

// Boot
if (process.argv[1] && (process.argv[1].endsWith('index.js') || process.argv[1].endsWith('index.ts'))) {
  const app = await buildApp()
  installProcessSafetyNets(app)
  try {
    await app.listen({ port: env.PORT, host: env.HOST })
    app.log.info({ port: env.PORT }, '🦫 kapibala API online')
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}
