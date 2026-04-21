import { env } from '../config/index.js'
import { redis } from '../db/redis.js'
import { enqueueNoteSideEffects } from '../queue/note-side-effects.js'

export type NoteEventType =
  | 'note.created'
  | 'note.updated'
  | 'note.deleted'
  | 'note.published'
  | 'note.pinned'

export interface NoteEventPayload {
  type: NoteEventType
  userId: string
  noteId: string
  title: string
  visibility: 'private' | 'public'
  wordCount: number
  tags: string[]
  triggeredAt: number
  source: 'notes-route' | 'future-worker' | 'system'
  meta?: Record<string, unknown>
}

const NOTE_EVENT_CHANNEL = 'kpbl:note-events'

export async function publishNoteEvent(payload: NoteEventPayload) {
  if (env.ENABLE_NOTE_SIDE_EFFECT_QUEUE) {
    await enqueueNoteSideEffects(payload)
    return
  }

  await redis.publish(NOTE_EVENT_CHANNEL, JSON.stringify(payload)).catch(() => undefined)
}

export function getNoteEventChannel() {
  return NOTE_EVENT_CHANNEL
}
