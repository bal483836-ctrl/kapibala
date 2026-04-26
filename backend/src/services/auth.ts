import argon2 from 'argon2'
import { nanoid } from 'nanoid'
import { prisma } from '../db/prisma.js'
import { env } from '../config/index.js'

type PublicUserInput = {
  id: string
  username: string
  nickname: string
  email: string | null
  phone: string | null
  phoneVerified?: boolean
  emailVerified?: boolean
  avatar: string | null
  bio: string | null
  headline?: string | null
  website?: string | null
  github?: string | null
  location?: string | null
  avatarColor?: string | null
  coverImage?: string | null
  tags: string[]
  level: number
  points: number
  role: string | { toLowerCase(): string }
  createdAt: Date
}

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

export function publicUser(u: PublicUserInput) {
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    email: u.email,
    phone: u.phone,
    phoneVerified: Boolean(u.phoneVerified),
    emailVerified: Boolean(u.emailVerified),
    avatar: u.avatar,
    bio: u.bio,
    headline: u.headline || undefined,
    website: u.website || undefined,
    github: u.github || undefined,
    location: u.location || undefined,
    avatarColor: u.avatarColor || undefined,
    coverImage: u.coverImage ?? undefined,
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
