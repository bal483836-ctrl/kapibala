/**
 * WebSocket 路由模块
 * 模块职责：维护用户实时连接，借助 Redis Pub/Sub 在多实例间转发消息
 * 主要端点分类：
 *   - 连接：/ws（认证后建立长连接）
 *   - 统计：/ws/stats
 * 涉及表/服务：DirectMessage；Redis Pub/Sub channel kpbl:push
 */
import type { FastifyInstance } from 'fastify'
import { redis } from '../db/redis.js'

interface LiveClient {
  userId: string
  socket: any
  joinedAt: number
}

const clients = new Map<string, Set<LiveClient>>()

// 中文摘要：将一个 WebSocket 客户端登记到用户连接表
function addClient(userId: string, client: LiveClient) {
  if (!clients.has(userId)) clients.set(userId, new Set())
  clients.get(userId)!.add(client)
}

// 中文摘要：从用户连接表移除断开的客户端
function removeClient(userId: string, client: LiveClient) {
  clients.get(userId)?.delete(client)
  if (clients.get(userId)?.size === 0) clients.delete(userId)
}

/** Push a JSON payload to every live socket of a user (if any). */
// 中文摘要：向某用户的所有本地 WebSocket 推送一条消息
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
// 中文摘要：向所有本地已认证 WebSocket 广播消息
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
// 中文摘要：通过 Redis 发布单用户实时事件，统一由订阅端转发
export async function publishRealtimeEvent(userId: string, payload: Record<string, unknown>) {
  try {
    await redis.publish('kpbl:push', JSON.stringify({ userId, payload }))
  } catch {
    pushToUser(userId, payload)
  }
}

// 中文摘要：通过 Redis 发布全站广播实时事件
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

  // 中文摘要：建立 WebSocket 长连接，处理鉴权与 dm/ping 消息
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

  // 中文摘要：返回当前节点的在线用户与连接数统计
  app.get('/ws/stats', { preHandler: app.authenticate }, async () => {
    let sockets = 0
    for (const set of clients.values()) sockets += set.size
    return { users: clients.size, sockets }
  })
}
