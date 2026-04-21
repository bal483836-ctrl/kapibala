import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4104/api'

async function login(email: string, password: string) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'password', email, password })
  })
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`)
  return res.json() as Promise<{ accessToken: string; user: { id: string } }>
}

async function main() {
  const app = await buildApp()
  await app.listen({ port: 4104, host: '127.0.0.1' })

  try {
    const admin = await login('admin@kapibala.dev', 'kapibala123')

    const createRes = await fetch(`${BASE}/notes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin.accessToken}`
      },
      body: JSON.stringify({
        title: '审计日志验证笔记',
        contentMarkdown: '这是一篇用于验证 note audit consumer 的测试笔记。',
        tags: ['audit', 'note-event'],
        isPublic: false,
        pinned: false
      })
    })
    if (!createRes.ok) throw new Error(`create note failed: ${createRes.status} ${await createRes.text()}`)
    const note = await createRes.json() as { id: string; title: string }

    const publishRes = await fetch(`${BASE}/notes/${note.id}/publish`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin.accessToken}`
      },
      body: JSON.stringify({ title: note.title, visibility: 'public', type: 'article' })
    })
    if (!publishRes.ok) throw new Error(`publish note failed: ${publishRes.status} ${await publishRes.text()}`)

    await new Promise((resolve) => setTimeout(resolve, 300))

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        actorId: admin.user.id,
        entityType: 'note',
        entityId: note.id,
        action: 'published'
      },
      orderBy: { createdAt: 'desc' }
    })

    const ok = Boolean(auditLog)

    console.log(JSON.stringify({
      ok,
      noteId: note.id,
      auditLogId: auditLog?.id || null,
      action: auditLog?.action || null,
      visibility: auditLog?.visibility || null,
      payload: auditLog?.payload || null
    }, null, 2))

    if (!ok) throw new Error('audit log verification failed')
  } finally {
    await app.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
