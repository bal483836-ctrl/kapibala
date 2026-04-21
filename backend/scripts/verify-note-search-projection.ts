import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4105/api'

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
  await app.listen({ port: 4105, host: '127.0.0.1' })

  try {
    const admin = await login('admin@kapibala.dev', 'kapibala123')

    const createRes = await fetch(`${BASE}/notes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin.accessToken}`
      },
      body: JSON.stringify({
        title: '搜索投影验证笔记',
        contentMarkdown: '这是一篇用于验证搜索投影消费者的测试笔记，包含 projection 和 search 关键字。',
        tags: ['search', 'projection'],
        isPublic: true,
        pinned: true
      })
    })
    if (!createRes.ok) throw new Error(`create note failed: ${createRes.status} ${await createRes.text()}`)
    const note = await createRes.json() as { id: string; title: string }

    await new Promise((resolve) => setTimeout(resolve, 300))

    const projection = await prisma.searchProjection.findUnique({
      where: {
        sourceType_sourceId: {
          sourceType: 'note',
          sourceId: note.id
        }
      }
    })

    const ok = Boolean(projection)

    console.log(JSON.stringify({
      ok,
      noteId: note.id,
      projectionId: projection?.id || null,
      sourceType: projection?.sourceType || null,
      title: projection?.title || null,
      visibility: projection?.visibility || null,
      excerpt: projection?.excerpt || null,
      tags: projection?.tags || [],
      payload: projection?.payload || null
    }, null, 2))

    if (!ok) throw new Error('search projection verification failed')
  } finally {
    await app.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
