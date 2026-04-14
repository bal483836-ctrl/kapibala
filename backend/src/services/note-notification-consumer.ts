import { prisma } from '../db/prisma.js'
import { redis } from '../db/redis.js'
import { getNoteEventChannel, type NoteEventPayload } from './note-events.js'

const PUSH_CHANNEL = 'kpbl:push'
let started = false
let subscriber: ReturnType<typeof redis.duplicate> | null = null

function buildRefUrl(event: NoteEventPayload) {
  return event.visibility === 'public' ? `/notes/${event.noteId}` : '/notes'
}

async function createFollowerNotifications(event: NoteEventPayload) {
  const followers = await prisma.follow.findMany({
    where: { toUserId: event.userId },
    select: { fromUserId: true }
  })

  if (!followers.length) return { count: 0 }

  const actor = await prisma.user.findUnique({
    where: { id: event.userId },
    select: { id: true, nickname: true, avatar: true }
  })

  const title = '关注的作者发布了新笔记'
  const body = `${actor?.nickname || '你关注的作者'} 发布了《${event.title}》`
  const refUrl = buildRefUrl(event)

  await prisma.notification.createMany({
    data: followers.map((follower) => ({
      userId: follower.fromUserId,
      type: 'SYSTEM',
      title,
      body,
      avatar: actor?.avatar || null,
      refUrl
    })),
    skipDuplicates: false
  })

  await Promise.allSettled(
    followers.map((follower) =>
      redis.publish(PUSH_CHANNEL, JSON.stringify({
        userId: follower.fromUserId,
        payload: {
          type: 'notification',
          category: 'note.published',
          title,
          body,
          refUrl,
          actorId: actor?.id,
          ts: Date.now()
        }
      }))
    )
  )

  return { count: followers.length }
}

async function createOwnerWorkflowNotification(event: NoteEventPayload) {
  if (event.type !== 'note.pinned') return { created: false }

  const title = '笔记已置顶'
  const body = `《${event.title}》已进入你的重点笔记列表。`
  const refUrl = '/notes'

  await prisma.notification.create({
    data: {
      userId: event.userId,
      type: 'SYSTEM',
      title,
      body,
      refUrl
    }
  })

  await redis.publish(PUSH_CHANNEL, JSON.stringify({
    userId: event.userId,
    payload: {
      type: 'notification',
      category: 'note.pinned',
      title,
      body,
      refUrl,
      ts: Date.now()
    }
  })).catch(() => undefined)

  return { created: true }
}

export async function processNoteNotificationEvent(event: NoteEventPayload) {
  if (event.type === 'note.published' && event.visibility === 'public') {
    await createFollowerNotifications(event)
    return
  }

  if (event.type === 'note.pinned') {
    await createOwnerWorkflowNotification(event)
  }
}

export async function startNoteNotificationConsumer() {
  if (started) return subscriber
  started = true
  subscriber = redis.duplicate()
  await subscriber.subscribe(getNoteEventChannel())
  subscriber.on('message', (_channel, raw) => {
    void (async () => {
      try {
        const event = JSON.parse(raw) as NoteEventPayload
        await processNoteNotificationEvent(event)
      } catch {
        // noop: the event channel should never take the API down
      }
    })()
  })
  return subscriber
}

export async function stopNoteNotificationConsumer() {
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
