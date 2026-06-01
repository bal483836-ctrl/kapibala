import { PrismaClient } from '@prisma/client'
import { env, isProd } from '../config/index.js'

/**
 * Runtime queries should always use DATABASE_URL, which in production is
 * expected to point at PgBouncer running in transaction mode. Prisma CLI
 * operations such as migrate / introspect / studio are kept on the direct
 * PostgreSQL path through DATABASE_DIRECT_URL declared in schema.prisma.
 *
 * 长期运行加固：当 DATABASE_URL 指向 PgBouncer（典型形式 host=pgbouncer 或
 * 端口 6432）时，自动追加 `pgbouncer=true` 参数，避免 Prisma 在 transaction
 * 模式连接池上复用 prepared statement 而出现 "prepared statement sN does
 * not exist" 的运行一段时间后才暴露的偶发错误。
 */
function normalizeDatabaseUrl(raw: string): string {
  try {
    const u = new URL(raw)
    const looksLikeBouncer =
      /pgbouncer/i.test(u.hostname) || u.port === '6432' || u.searchParams.get('pgbouncer') !== null
    if (looksLikeBouncer && !u.searchParams.has('pgbouncer')) {
      u.searchParams.set('pgbouncer', 'true')
    }
    // 加上合理的握手/获取连接超时，避免长期运行下死等
    if (!u.searchParams.has('connect_timeout')) u.searchParams.set('connect_timeout', '15')
    if (!u.searchParams.has('pool_timeout')) u.searchParams.set('pool_timeout', '20')
    return u.toString()
  } catch {
    return raw
  }
}

const runtimeDatabaseUrl = normalizeDatabaseUrl(env.DATABASE_URL)

export const prisma = new PrismaClient({
  log: isProd ? ['error', 'warn'] : ['warn', 'error'],
  errorFormat: 'minimal',
  datasources: { db: { url: runtimeDatabaseUrl } }
})

export async function shutdownPrisma() {
  await prisma.$disconnect()
}
