import { buildApp } from '../src/index.js'
import { prisma } from '../src/db/prisma.js'

const BASE = 'http://127.0.0.1:4106/api'

async function requestJson<T>(input: string, init?: RequestInit) {
  const res = await fetch(input, init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${init?.method || 'GET'} ${input} failed: ${res.status} ${text}`)
  return text ? JSON.parse(text) as T : ({} as T)
}

async function main() {
  const app = await buildApp()
  await app.listen({ port: 4106, host: '127.0.0.1' })

  const createdNoteIds: string[] = []
  const createdFolderIds: string[] = []

  try {
    const loginJson = await requestJson<{ accessToken: string; user: { id: string } }>(`${BASE}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'password', email: 'admin@kapibala.dev', password: 'kapibala123' })
    })

    const authHeaders = {
      'content-type': 'application/json',
      authorization: `Bearer ${loginJson.accessToken}`
    }

    const suffix = `${Date.now()}`
    const folderAlpha = await requestJson<{ id: string; name: string }>(`${BASE}/note-folders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: `排序验证目录A-${suffix}`, orderIndex: 0 })
    })
    createdFolderIds.push(folderAlpha.id)

    const folderBeta = await requestJson<{ id: string; name: string }>(`${BASE}/note-folders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: `排序验证目录B-${suffix}`, orderIndex: 1 })
    })
    createdFolderIds.push(folderBeta.id)

    const folderChild = await requestJson<{ id: string; name: string }>(`${BASE}/note-folders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: `排序验证子目录-${suffix}`, parentId: folderAlpha.id, orderIndex: 0 })
    })
    createdFolderIds.push(folderChild.id)

    await requestJson<{ ok: true }>(`${BASE}/note-folders/reorder`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ folderId: folderBeta.id, targetParentId: folderAlpha.id, targetIndex: 1 })
    })

    const noteFirst = await requestJson<{ id: string; title: string; folderId: string | null }>(`${BASE}/notes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: `排序验证笔记1-${suffix}`, contentMarkdown: 'alpha', folderId: folderAlpha.id })
    })
    createdNoteIds.push(noteFirst.id)

    const noteSecond = await requestJson<{ id: string; title: string; folderId: string | null }>(`${BASE}/notes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: `排序验证笔记2-${suffix}`, contentMarkdown: 'beta', folderId: folderAlpha.id })
    })
    createdNoteIds.push(noteSecond.id)

    const rootNote = await requestJson<{ id: string; title: string; folderId: string | null }>(`${BASE}/notes`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: `排序验证根笔记-${suffix}`, contentMarkdown: 'root note' })
    })
    createdNoteIds.push(rootNote.id)

    await requestJson<{ ok: true }>(`${BASE}/notes/reorder`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ noteId: rootNote.id, targetFolderId: folderAlpha.id, targetIndex: 1 })
    })

    await requestJson<{ ok: true }>(`${BASE}/notes/reorder`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ noteId: noteSecond.id, targetFolderId: null, targetIndex: 0 })
    })

    const folders = await requestJson<Array<{ id: string; name: string; parentId: string | null; orderIndex: number }>>(`${BASE}/note-folders`, {
      method: 'GET',
      headers: { authorization: `Bearer ${loginJson.accessToken}` }
    })
    const notes = await requestJson<Array<{ id: string; title: string; folderId: string | null; orderIndex: number }>>(`${BASE}/notes`, {
      method: 'GET',
      headers: { authorization: `Bearer ${loginJson.accessToken}` }
    })

    const alphaChildren = folders
      .filter((item) => item.parentId === folderAlpha.id)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((item) => ({ id: item.id, name: item.name, orderIndex: item.orderIndex }))
    const alphaNotes = notes
      .filter((item) => item.folderId === folderAlpha.id)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((item) => ({ id: item.id, title: item.title, orderIndex: item.orderIndex }))
    const rootNotes = notes
      .filter((item) => item.folderId === null)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((item) => ({ id: item.id, title: item.title, orderIndex: item.orderIndex }))

    const folderMoveOk = alphaChildren.length >= 2
      && alphaChildren[0]?.id === folderChild.id
      && alphaChildren[1]?.id === folderBeta.id
    const alphaNoteOrderOk = alphaNotes.length >= 2
      && alphaNotes[0]?.id === noteFirst.id
      && alphaNotes[1]?.id === rootNote.id
    const rootNoteOrderOk = rootNotes[0]?.id === noteSecond.id

    if (!folderMoveOk || !alphaNoteOrderOk || !rootNoteOrderOk) {
      throw new Error(`reorder verification failed: ${JSON.stringify({ alphaChildren, alphaNotes, rootNotes })}`)
    }

    console.log(JSON.stringify({
      ok: true,
      folders: {
        folderAlphaId: folderAlpha.id,
        alphaChildren
      },
      notes: {
        alphaNotes,
        rootNotes
      }
    }, null, 2))
  } finally {
    if (createdNoteIds.length) {
      await prisma.note.deleteMany({ where: { id: { in: createdNoteIds } } })
    }
    if (createdFolderIds.length) {
      await prisma.noteFolder.deleteMany({ where: { id: { in: createdFolderIds } } })
    }
    await app.close()
    await prisma.$disconnect()
  }
}

main()
  .then(() => {
    process.exit(0)
  })
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
