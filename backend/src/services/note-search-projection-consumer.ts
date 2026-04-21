import { Prisma } from '@prisma/client'
import { prisma } from '../db/prisma.js'
import { redis } from '../db/redis.js'
import { getNoteEventChannel, type NoteEventPayload } from './note-events.js'

let started = false
let subscriber: ReturnType<typeof redis.duplicate> | null = null
const DEDUPE_TTL_SECONDS = 300

function getDedupeKey(event: NoteEventPayload) {
  return `kpbl:search-projection:note:${event.type}:${event.noteId}:${event.triggeredAt}`
}

async function shouldProcess(event: NoteEventPayload) {
  const result = await redis.set(getDedupeKey(event), '1', 'EX', DEDUPE_TTL_SECONDS, 'NX')
  return result === 'OK'
}

function buildExcerpt(contentMarkdown: string) {
  return contentMarkdown.replace(/[#>*`\-\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)
}

async function upsertNoteProjection(noteId: string) {
  const note = await prisma.note.findUnique({
    where: { id: noteId },
    include: {
      folder: { select: { id: true, name: true } },
      attachments: { select: { id: true } },
      publishLinks: {
        select: {
          id: true,
          postId: true,
          channel: true,
          status: true,
          updatedAt: true
        },
        orderBy: { updatedAt: 'desc' },
        take: 1
      }
    }
  })

  if (!note) {
    await prisma.searchProjection.deleteMany({
      where: { sourceType: 'note', sourceId: noteId }
    })
    return
  }

  const latestPublishLink = note.publishLinks[0]
  const payload: Prisma.InputJsonValue = {
    folder: note.folder ? { id: note.folder.id, name: note.folder.name } : null,
    attachmentCount: note.attachments.length,
    pinned: note.pinned,
    wordCount: note.wordCount,
    publish: latestPublishLink
      ? {
          id: latestPublishLink.id,
          postId: latestPublishLink.postId,
          channel: latestPublishLink.channel,
          status: latestPublishLink.status,
          updatedAt: latestPublishLink.updatedAt.toISOString()
        }
      : null
  }

  await prisma.searchProjection.upsert({
    where: {
      sourceType_sourceId: {
        sourceType: 'note',
        sourceId: note.id
      }
    },
    create: {
      sourceType: 'note',
      sourceId: note.id,
      ownerId: note.ownerId,
      title: note.title,
      excerpt: buildExcerpt(note.contentMarkdown),
      tags: note.tags,
      visibility: note.isPublic ? 'PUBLIC' : 'PRIVATE',
      payload
    },
    update: {
      ownerId: note.ownerId,
      title: note.title,
      excerpt: buildExcerpt(note.contentMarkdown),
      tags: note.tags,
      visibility: note.isPublic ? 'PUBLIC' : 'PRIVATE',
      payload
    }
  })
}

export async function processNoteSearchProjectionEvent(event: NoteEventPayload) {
  if (!(await shouldProcess(event))) return
  await upsertNoteProjection(event.noteId)
}

export async function startNoteSearchProjectionConsumer() {
  if (started) return subscriber
  started = true
  subscriber = redis.duplicate()
  await subscriber.subscribe(getNoteEventChannel())
  subscriber.on('message', (_channel, raw) => {
    void (async () => {
      try {
        const event = JSON.parse(raw) as NoteEventPayload
        await processNoteSearchProjectionEvent(event)
      } catch {
        // noop: search projection maintenance should never bring the API down
      }
    })()
  })
  return subscriber
}

export async function stopNoteSearchProjectionConsumer() {
  if (!subscriber) return
  try {
    await subscriber.quit()
  } catch {
    // noop
  } finally {
    subscriber = null
    started = false
  }
}
