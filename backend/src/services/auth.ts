import argon2 from 'argon2'
import { nanoid } from 'nanoid'
import { prisma } from '../db/prisma.js'
import { env } from '../config/index.js'
import type { User } from '@prisma/client'

export async function hashPassword(password: string) {
  return argon2.hash(password)
}
export async function verifyPassword(hash: string, password: string) {
  return argon2.verify(hash, password)
}

export async function issueSession(user: { id: string; role: string }, userAgent?: string, ip?: string) {
  const refreshToken = nanoid(48)
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshToken,
      userAgent: userAgent || null,
      ip: ip || null,
      expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000)
    }
  })
  return { session, refreshToken }
}

export async function rotateSession(refreshToken: string) {
  const session = await prisma.session.findUnique({ where: { refreshToken } })
  if (!session || session.revokedAt || session.expiresAt < new Date()) return null
  const user = await prisma.user.findUnique({ where: { id: session.userId } })
  if (!user) return null
  const newToken = nanoid(48)
  await prisma.session.update({
    where: { id: session.id },
    data: { refreshToken: newToken, expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000) }
  })
  return { user, refreshToken: newToken }
}

export function publicUser(u: User) {
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    email: u.email,
    phone: u.phone,
    avatar: u.avatar,
    bio: u.bio,
    tags: u.tags,
    level: u.level,
    points: u.points,
    role: u.role.toLowerCase(),
    createdAt: u.createdAt
  }
}

export function authConfig() {
  return {
    accessExpires: env.JWT_EXPIRES_IN,
    refreshExpires: env.JWT_REFRESH_EXPIRES_IN
  }
}
