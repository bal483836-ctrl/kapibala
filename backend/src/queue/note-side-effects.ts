import { Queue, Worker, type JobsOptions, type WorkerOptions } from 'bullmq'
import { env } from '../config/index.js'
import { redis } from '../db/redis.js'
import type { NoteEventPayload } from '../services/note-events.js'
import { processNoteAuditEvent } from '../services/note-audit-consumer.js'
import { processNoteNotificationEvent } from '../services/note-notification-consumer.js'
import { processNoteSearchProjectionEvent } from '../services/note-search-projection-consumer.js'

export type NoteSideEffectJobName = 'notification' | 'audit' | 'search_projection'

export interface NoteSideEffectJobData {
  event: NoteEventPayload
}

const NOTE_SIDE_EFFECT_QUEUE = 'note-side-effects'

function createBullConnection() {
  return redis.duplicate({
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false
  })
}

const queueConnection = createBullConnection()

export const noteSideEffectQueue = new Queue<NoteSideEffectJobData>(NOTE_SIDE_EFFECT_QUEUE, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: env.NOTE_SIDE_EFFECT_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: env.NOTE_SIDE_EFFECT_RETRY_DELAY_MS },
    removeOnComplete: 1000,
    removeOnFail: 5000
  }
})

function getJobId(jobName: NoteSideEffectJobName, event: NoteEventPayload) {
  return `note:${jobName}:${event.type}:${event.noteId}:${event.triggeredAt}`
}

function buildJobOptions(jobName: NoteSideEffectJobName, event: NoteEventPayload): JobsOptions {
  return {
    jobId: getJobId(jobName, event)
  }
}

export async function enqueueNoteSideEffects(event: NoteEventPayload) {
  await noteSideEffectQueue.add('notification', { event }, buildJobOptions('notification', event))
  await noteSideEffectQueue.add('audit', { event }, buildJobOptions('audit', event))
  await noteSideEffectQueue.add('search_projection', { event }, buildJobOptions('search_projection', event))
}

async function runJob(jobName: NoteSideEffectJobName, event: NoteEventPayload) {
  if (jobName === 'notification') {
    await processNoteNotificationEvent(event)
    return
  }

  if (jobName === 'audit') {
    await processNoteAuditEvent(event)
    return
  }

  await processNoteSearchProjectionEvent(event)
}

export function createNoteSideEffectWorker(options: Partial<WorkerOptions> = {}) {
  const workerConnection = createBullConnection()

  const worker = new Worker<NoteSideEffectJobData>(
    NOTE_SIDE_EFFECT_QUEUE,
    async (job) => {
      await runJob(job.name as NoteSideEffectJobName, job.data.event)
    },
    {
      connection: workerConnection,
      concurrency: env.NOTE_SIDE_EFFECT_WORKER_CONCURRENCY,
      ...options
    }
  )

  worker.on('failed', (job, error) => {
    console.error('[queue:note-side-effects] job failed', {
      id: job?.id,
      name: job?.name,
      message: error.message
    })
  })

  return worker
}

export async function closeNoteSideEffectQueue() {
  await noteSideEffectQueue.close()
  await queueConnection.quit()
}
