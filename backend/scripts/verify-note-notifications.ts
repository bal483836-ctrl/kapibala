import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4102/api'

async function login(email: string, password: string) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'password', email, password })
  })
  if (!res.ok) throw new Error(`login failed for ${email}: ${res.status} ${await res.text()}`)
  return res.json() as Promise<{ accessToken: string; user: { id: string } }>
}

async function main() {
  const app = await buildApp()
  await app.listen({ port: 4102, host: '127.0.0.1' })

  try {
    const admin = await prisma.user.findUnique({ where: { email: 'admin@kapibala.dev' } })
    if (!admin) throw new Error('seed admin user not found')

    let follower = await prisma.user.findUnique({ where: { email: 'follower@kapibala.dev' } })
    if (!follower) {
      follower = await prisma.user.create({
        data: {
          username: 'kpbl_follower_verify',
          nickname: 'Follower Verify',
          email: 'follower@kapibala.dev',
          passwordHash: admin.passwordHash,
          wallet: { create: {} }
        }
      })
    }

    await prisma.follow.upsert({
      where: { fromUserId_toUserId: { fromUserId: follower.id, toUserId: admin.id } },
      update: {},
      create: { fromUserId: follower.id, toUserId: admin.id }
    })

    const adminLogin = await login('admin@kapibala.dev', 'kapibala123')

    const createRes = await fetch(`${BASE}/notes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminLogin.accessToken}`
      },
      body: JSON.stringify({
        title: '通知联调验证笔记',
        contentMarkdown: '用于验证 note.published 事件与通知消费。',
        tags: ['notification', 'event'],
        isPublic: true,
        pinned: false
      })
    })
    if (!createRes.ok) throw new Error(`create public note failed: ${createRes.status} ${await createRes.text()}`)
    const note = await createRes.json() as { id: string; title: string }

    await new Promise((resolve) => setTimeout(resolve, 600))

    const notifications = await prisma.notification.findMany({
      where: { userId: follower.id },
      orderBy: { createdAt: 'desc' },
      take: 5
    })

    const match = notifications.find((item) => (item.refUrl || '').includes(note.id) || (item.body || '').includes(note.title))

    console.log(JSON.stringify({
      ok: Boolean(match),
      noteId: note.id,
      followerId: follower.id,
      notification: match ? {
        id: match.id,
        type: match.type,
        title: match.title,
        body: match.body,
        refUrl: match.refUrl
      } : null,
      recentCount: notifications.length
    }, null, 2))

    if (!match) throw new Error('expected follower notification was not created')
  } finally {
    await app.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
