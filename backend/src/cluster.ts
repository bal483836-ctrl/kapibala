/**
 * Optional clustered entry for the backend.
 *
 * A single Node.js Fastify worker comfortably sustains ~5k req/s with the
 * typical routes in this repo. To reliably support 1000+ concurrent users
 * with long-lived WebSocket connections we fan out across all available
 * cores using Node's built-in cluster module, and rely on Redis pub/sub plus
 * BullMQ queues for cross-process event fan-out and asynchronous work.
 */
import cluster from 'node:cluster'
import os from 'node:os'
import { buildApp, installProcessSafetyNets } from './index.js'
import { env } from './config/index.js'

if (cluster.isPrimary) {
  const count = Math.max(2, Number(process.env.WEB_CONCURRENCY || os.cpus().length))
  console.log(`[cluster] spawning ${count} worker(s)`)
  for (let i = 0; i < count; i++) cluster.fork()
  cluster.on('exit', (worker, code, signal) => {
    console.error(`[cluster] worker ${worker.process.pid} exited (${signal || code}); respawning`)
    cluster.fork()
  })
} else {
  const app = await buildApp()
  installProcessSafetyNets(app)
  try {
    await app.listen({ port: env.PORT, host: env.HOST })
    app.log.info({ pid: process.pid }, '🦫 kapibala worker ready')
  } catch (err) {
    console.error(err)
    process.exit(1)
  }
}
