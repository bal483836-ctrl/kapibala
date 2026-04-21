import type { PrismaClient } from '@prisma/client'
import type Redis from 'ioredis'
import type { FastifyRequest, FastifyReply } from 'fastify'

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient
    redis: Redis
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>
    optionalAuth: (req: FastifyRequest) => Promise<void>
  }
  interface FastifyRequest {
    user?: { sub: string; role?: string }
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role?: string }
    user: { sub: string; role?: string }
  }
}
