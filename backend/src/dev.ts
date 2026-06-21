import { buildApp, installProcessSafetyNets } from './index.js'
import { env } from './config/index.js'

const app = await buildApp()
installProcessSafetyNets(app)

try {
  await app.listen({ port: env.PORT, host: env.HOST })
  app.log.info({ port: env.PORT }, '🦫 kapibala API dev server online')
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
