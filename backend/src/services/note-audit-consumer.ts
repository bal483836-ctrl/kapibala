import { Prisma } from '@prisma/client'
import { prisma } from '../db/prisma.js'
import { redis } from '../db/redis.js'
import { getNoteEventChannel, type NoteEventPayload } from './note-events.js'

let started = false
let subscriber: ReturnType<typeof redis.duplicate> | null = null
const DEDUPE_TTL_SECONDS = 300

function getDedupeKey(event: NoteEventPayload) {
  return `kpbl:audit:note:${event.type}:${event.noteId}:${event.triggeredAt}`
}

async function shouldProcess(event: NoteEventPayload) {
  const result = await redis.set(getDedupeKey(event), '1', 'EX', DEDUPE_TTL_SECONDS, 'NX')
  return result === 'OK'
}

async function writeAuditLog(event: NoteEventPayload) {
  const payload: Prisma.InputJsonValue = {
    title: event.title,
    wordCount: event.wordCount,
    tags: event.tags,
    source: event.source,
    triggeredAt: event.triggeredAt,
    meta: (event.meta ?? {}) as Prisma.InputJsonValue
  }

  await prisma.auditLog.create({
    data: {
      actorId: event.userId,
      entityType: 'note',
      entityId: event.noteId,
      action: event.type.replace('note.', ''),
      visibility: event.visibility,
      payload
    }
  })
}

export async function processNoteAuditEvent(event: NoteEventPayload) {
  if (!(await shouldProcess(event))) return
  await writeAuditLog(event)
}

export async function startNoteAuditConsumer() {
  if (started) return subscriber
  started = true
  subscriber = redis.duplicate()
  await subscriber.subscribe(getNoteEventChannel())
  subscriber.on('message', (_channel, raw) => {
    void (async () => {
      try {
        const event = JSON.parse(raw) as NoteEventPayload
        await processNoteAuditEvent(event)
      } catch {
        // noop: audit logging must never bring the API down
      }
    })()
  })
  return subscriber
}

export async function stopNoteAuditConsumer() {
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
