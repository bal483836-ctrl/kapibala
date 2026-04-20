import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'

const prisma = new PrismaClient()

const username = process.env.ADMIN_USERNAME || 'adminops'
const password = process.env.ADMIN_PASSWORD || 'Kapibala@2026!'
const nickname = process.env.ADMIN_NICKNAME || 'Admin Ops'

async function main() {
  const passwordHash = await argon2.hash(password)
  const existing = await prisma.user.findUnique({ where: { username } })

  if (existing) {
    const user = await prisma.user.update({
      where: { username },
      data: {
        nickname,
        role: 'ADMIN',
        passwordHash,
        deletedAt: null,
        wallet: existing.id ? undefined : { create: {} },
      },
      select: { id: true, username: true, nickname: true, role: true }
    })
    console.log(JSON.stringify({ mode: 'updated', user, username, password }, null, 2))
    return
  }

  const user = await prisma.user.create({
    data: {
      username,
      nickname,
      role: 'ADMIN',
      passwordHash,
      wallet: { create: {} },
    },
    select: { id: true, username: true, nickname: true, role: true }
  })

  console.log(JSON.stringify({ mode: 'created', user, username, password }, null, 2))
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
