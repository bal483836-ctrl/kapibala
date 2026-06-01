import { createNoteSideEffectWorker } from './queue/note-side-effects.js'
import { createVideoTranscodeWorker } from './queue/video-transcode.js'
import { env } from './config/index.js'
import { shutdownPrisma } from './db/prisma.js'
import { redis } from './db/redis.js'

async function main() {
  // 后台 worker 进程同样需要兜底：任何未捕获的 rejection（比如某次入库失败、
  // 某次外部 HTTP 超时）默认会让 Node 直接退出，进而表现为"长时间运行后
  // 队列消费停了 / 数据库连接断开"。仅记日志，不杀进程。
  process.on('unhandledRejection', (reason) => {
    console.error('[worker] unhandledRejection (kept alive)', reason)
  })
  process.on('uncaughtException', (err) => {
    console.error('[worker] uncaughtException (kept alive)', err)
  })

  const worker = createNoteSideEffectWorker()
  await worker.waitUntilReady()
  console.log(`[worker] note side effect worker ready (concurrency=${env.NOTE_SIDE_EFFECT_WORKER_CONCURRENCY})`)

  const transcodeWorker = createVideoTranscodeWorker()
  await transcodeWorker.waitUntilReady()
  console.log('[worker] video transcode worker ready (concurrency=1)')

  let shuttingDown = false
  const shutdown = async () => {
    if (shuttingDown) return
    shuttingDown = true
    try {
      await worker.close()
      await transcodeWorker.close()
      await shutdownPrisma()
      await redis.quit()
    } catch (err) {
      console.error('[worker] shutdown error', err)
    } finally {
      process.exit(0)
    }
  }

  process.once('SIGINT', () => { void shutdown() })
  process.once('SIGTERM', () => { void shutdown() })
}

void main().catch(async (error) => {
  console.error('[worker] fatal startup error', error)
  await shutdownPrisma().catch(() => undefined)
  await redis.quit().catch(() => undefined)
  process.exit(1)
})
