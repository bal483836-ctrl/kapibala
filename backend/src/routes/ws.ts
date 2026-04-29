import type { FastifyInstance } from 'fastify'
import { redis } from '../db/redis.js'

interface LiveClient {
  userId: string
  socket: any
  joinedAt: number
}

const clients = new Map<string, Set<LiveClient>>()

function addClient(userId: string, client: LiveClient) {
  if (!clients.has(userId)) clients.set(userId, new Set())
  clients.get(userId)!.add(client)
}

function removeClient(userId: string, client: LiveClient) {
  clients.get(userId)?.delete(client)
  if (clients.get(userId)?.size === 0) clients.delete(userId)
}

/** Push a JSON payload to every live socket of a user (if any). */
export function pushToUser(userId: string, payload: Record<string, unknown>) {
  const set = clients.get(userId)
  if (!set) return 0
  const line = JSON.stringify(payload)
  let sent = 0
  for (const c of set) {
    try {
      c.socket.send(line)
      sent++
    } catch {
      // swallow socket errors for single recipient fan-out
    }
  }
  return sent
}

/** Push a JSON payload to every live authenticated socket. */
export function pushToAll(payload: Record<string, unknown>) {
  const line = JSON.stringify(payload)
  let sent = 0
  for (const set of clients.values()) {
    for (const c of set) {
      try {
        c.socket.send(line)
        sent++
      } catch {
        // swallow socket errors for global fan-out
      }
    }
  }
  return sent
}

/**
 * Publish a realtime event through Redis so all instances, including the local
 * one, relay it through the same path. This avoids duplicate delivery when the
 * sender and recipient are connected to the same node.
 */
export async function publishRealtimeEvent(userId: string, payload: Record<string, unknown>) {
  try {
    await redis.publish('kpbl:push', JSON.stringify({ userId, payload }))
  } catch {
    pushToUser(userId, payload)
  }
}

export async function publishGlobalRealtimeEvent(payload: Record<string, unknown>) {
  try {
    await redis.publish('kpbl:push', JSON.stringify({ broadcast: true, payload }))
  } catch {
    pushToAll(payload)
  }
}

export function registerWsRoutes(app: FastifyInstance) {
  const sub = redis.duplicate()
  sub.subscribe('kpbl:push').catch(() => undefined)
  sub.on('message', (_channel, raw) => {
    try {
      const msg = JSON.parse(raw) as { userId?: string; broadcast?: boolean; payload: Record<string, unknown> }
      if (msg.broadcast) {
        pushToAll(msg.payload)
      } else if (msg.userId) {
        pushToUser(msg.userId, msg.payload)
      }
    } catch {
      // ignore malformed broadcast messages
    }
  })

  app.get('/ws', { websocket: true }, (connection, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost')
    const token = (req.headers.authorization?.split(' ')[1]) || url.searchParams.get('token') || ''
    let userId = ''
    try {
      const payload = app.jwt.verify(token) as { sub: string }
      userId = payload?.sub || ''
    } catch {
      // anonymous socket allowed for now
    }

    const socket = (connection as any).socket ?? connection
    if (!userId) {
      try {
        socket.send(JSON.stringify({ type: 'error', code: 'UNAUTHORIZED', message: 'WebSocket authentication required' }))
      } catch {
        // noop
      }
      try {
        socket.close(1008, 'Authentication required')
      } catch {
        // noop
      }
      return
    }

    const client: LiveClient = { userId, socket, joinedAt: Date.now() }
    addClient(userId, client)
    try {
      socket.send(JSON.stringify({ type: 'hello', userId, ts: Date.now() }))
    } catch {
      // noop
    }

    socket.on('message', async (raw: Buffer) => {
      let msg: any = {}
      try {
        msg = JSON.parse(raw.toString('utf8'))
      } catch {
        return
      }

      if (msg?.type === 'ping') {
        try {
          socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }))
        } catch {
          // noop
        }
        return
      }

      if (msg?.type === 'dm' && userId) {
        const to = String(msg.to || '')
        const text = String(msg.text || '').slice(0, 2000)
        if (!to || !text) return

        const row = await app.prisma.directMessage.create({
          data: { authorId: userId, recipientId: to, content: text }
        })

        const payload = { type: 'dm', id: row.id, from: userId, to, text, ts: row.createdAt.getTime() }
        await Promise.all([
          publishRealtimeEvent(to, payload),
          publishRealtimeEvent(userId, { ...payload, self: true })
        ])
      }
    })

    socket.on('close', () => {
      if (userId) removeClient(userId, client)
    })
  })

  app.get('/ws/stats', { preHandler: app.authenticate }, async () => {
    let sockets = 0
    for (const set of clients.values()) sockets += set.size
    return { users: clients.size, sockets }
  })
}
