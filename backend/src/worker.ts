import { createNoteSideEffectWorker } from './queue/note-side-effects.js'
import { createVideoTranscodeWorker } from './queue/video-transcode.js'
import { env } from './config/index.js'
import { shutdownPrisma } from './db/prisma.js'
import { redis } from './db/redis.js'

async function main() {
  const worker = createNoteSideEffectWorker()
  await worker.waitUntilReady()
  console.log(`[worker] note side effect worker ready (concurrency=${env.NOTE_SIDE_EFFECT_WORKER_CONCURRENCY})`)

  const transcodeWorker = createVideoTranscodeWorker()
  await transcodeWorker.waitUntilReady()
  console.log('[worker] video transcode worker ready (concurrency=1)')

  const shutdown = async () => {
    await worker.close()
    await transcodeWorker.close()
    await shutdownPrisma()
    await redis.quit()
    process.exit(0)
  }

  process.on('SIGINT', () => { void shutdown() })
  process.on('SIGTERM', () => { void shutdown() })
}

void main().catch(async (error) => {
  console.error('[worker] fatal startup error', error)
  await shutdownPrisma().catch(() => undefined)
  await redis.quit().catch(() => undefined)
  process.exit(1)
})
