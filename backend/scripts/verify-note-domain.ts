import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4101/api'

async function main() {
  const app = await buildApp()
  await app.listen({ port: 4101, host: '127.0.0.1' })

  try {
    const loginRes = await fetch(`${BASE}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'password', email: 'admin@kapibala.dev', password: 'kapibala123' })
    })

    if (!loginRes.ok) {
      throw new Error(`login failed: ${loginRes.status} ${await loginRes.text()}`)
    }

    const loginJson = await loginRes.json() as { accessToken: string; user: { id: string } }
    const authHeaders = {
      'content-type': 'application/json',
      authorization: `Bearer ${loginJson.accessToken}`
    }

    const folderRes = await fetch(`${BASE}/note-folders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: '商业化验证目录', orderIndex: 1 })
    })
    if (!folderRes.ok) throw new Error(`create folder failed: ${folderRes.status} ${await folderRes.text()}`)
    const folder = await folderRes.json() as { id: string; name: string }

    const noteRes = await fetch(`${BASE}/notes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: '商业化笔记域联调验证',
        contentMarkdown: '# 验证\n\n这是一个真实联调生成的测试笔记。',
        tags: ['验证', '商业化'],
        isPublic: false,
        pinned: true,
        folderId: folder.id
      })
    })
    if (!noteRes.ok) throw new Error(`create note failed: ${noteRes.status} ${await noteRes.text()}`)
    const note = await noteRes.json() as { id: string; title: string; folderId: string | null }

    const upload = await prisma.upload.create({
      data: {
        ownerId: loginJson.user.id,
        url: 'https://example.com/test-assets/kapibala-note-proof.txt',
        key: `verify-note-domain-${Date.now()}`,
        mimeType: 'text/plain',
        size: 128
      }
    })

    const attachmentRes = await fetch(`${BASE}/notes/${note.id}/attachments`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ uploadId: upload.id, kind: 'reference', orderIndex: 0 })
    })
    if (!attachmentRes.ok) throw new Error(`attach upload failed: ${attachmentRes.status} ${await attachmentRes.text()}`)
    const attachment = await attachmentRes.json() as { id: string; uploadId: string }

    const detailRes = await fetch(`${BASE}/notes/${note.id}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${loginJson.accessToken}` }
    })
    if (!detailRes.ok) throw new Error(`get note detail failed: ${detailRes.status} ${await detailRes.text()}`)
    const detail = await detailRes.json() as {
      id: string
      title: string
      folder: { id: string; name: string } | null
      attachments: Array<{ id: string; uploadId: string; kind: string }>
    }

    console.log(JSON.stringify({
      ok: true,
      folder: { id: folder.id, name: folder.name },
      note: { id: detail.id, title: detail.title, folderId: note.folderId, resolvedFolderName: detail.folder?.name ?? null },
      attachment: {
        id: attachment.id,
        uploadId: attachment.uploadId,
        countInDetail: detail.attachments.length,
        kinds: detail.attachments.map((item) => item.kind)
      }
    }, null, 2))
  } finally {
    await app.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
