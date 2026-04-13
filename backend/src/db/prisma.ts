import { PrismaClient } from '@prisma/client'
import { env, isProd } from '../config/index.js'

/**
 * Prisma is created with conservative pooling parameters so that a single
 * Node.js process can comfortably drive ~1k concurrent HTTP connections
 * without overwhelming PostgreSQL. In production we expect PgBouncer to
 * sit in front of Postgres; Prisma's own connection pool remains small.
 */
export const prisma = new PrismaClient({
  log: isProd ? ['error', 'warn'] : ['warn', 'error'],
  datasources: { db: { url: env.DATABASE_URL } }
})

export async function shutdownPrisma() {
  await prisma.$disconnect()
}
