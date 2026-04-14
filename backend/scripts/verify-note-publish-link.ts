import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4103/api'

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
  await app.listen({ port: 4103, host: '127.0.0.1' })

  try {
    const admin = await login('admin@kapibala.dev', 'kapibala123')

    const createRes = await fetch(`${BASE}/notes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin.accessToken}`
      },
      body: JSON.stringify({
        title: '发布映射验证笔记',
        contentMarkdown: '这是一篇用于验证 note publish link 的测试笔记。',
        tags: ['publish', 'mapping'],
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
      body: JSON.stringify({
        title: `${note.title}（已发布）`,
        visibility: 'public',
        type: 'article'
      })
    })
    if (!publishRes.ok) throw new Error(`publish note failed: ${publishRes.status} ${await publishRes.text()}`)
    const publishResult = await publishRes.json() as { postId: string; publishLink: { id: string } }

    const [post, link, updatedNote] = await Promise.all([
      prisma.post.findUnique({ where: { id: publishResult.postId } }),
      prisma.notePublishLink.findUnique({ where: { id: publishResult.publishLink.id } }),
      prisma.note.findUnique({ where: { id: note.id } })
    ])

    const ok = Boolean(post && link && updatedNote?.isPublic)

    console.log(JSON.stringify({
      ok,
      noteId: note.id,
      postId: post?.id || null,
      linkId: link?.id || null,
      notePublic: updatedNote?.isPublic || false,
      postTitle: post?.title || null,
      linkChannel: link?.channel || null,
      linkStatus: link?.status || null
    }, null, 2))

    if (!ok) throw new Error('note publish mapping verification failed')
  } finally {
    await app.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
