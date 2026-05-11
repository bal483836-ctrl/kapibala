import type { FastifyInstance } from 'fastify'

type ActorLike = { role?: string } | null | undefined

/** Returns true if the actor has ADMIN or MODERATOR role. */
export function isAdminActor(user: ActorLike): boolean {
  return ['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())
}

/** Throws 403 unless actor is an admin/moderator. */
export function requireAdmin(app: FastifyInstance, user: ActorLike): void {
  if (!isAdminActor(user)) throw app.httpErrors.forbidden('仅管理员可访问')
}
