import { PrismaClient } from '@prisma/client'
import { env, isProd } from '../config/index.js'

/**
 * Runtime queries should always use DATABASE_URL, which in production is
 * expected to point at PgBouncer running in transaction mode. Prisma CLI
 * operations such as migrate / introspect / studio are kept on the direct
 * PostgreSQL path through DATABASE_DIRECT_URL declared in schema.prisma.
 */
export const prisma = new PrismaClient({
  log: isProd ? ['error', 'warn'] : ['warn', 'error'],
  datasources: { db: { url: env.DATABASE_URL } }
})

export async function shutdownPrisma() {
  await prisma.$disconnect()
}
