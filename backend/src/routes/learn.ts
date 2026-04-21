import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { resolveModelRoute, routeChatResult } from '../services/ai.js'
import {
  assertUserAiQuotaAvailable,
  commitUserAiQuotaUsage,
  estimateMessagesTokens,
  recordAiUsageLog
} from '../services/ai-metering.js'

const generateTrackBody = z.object({
  prompt: z.string().trim().min(2).max(300)
})

const generateBranchBody = z.object({
  prompt: z.string().trim().max(300).optional()
})

type PlannedNode = {
  title: string
  description: string
  kind?: string
  level?: number
}

type PlannedTrack = {
  title: string
  description: string
  nodes: PlannedNode[]
}

export function parseJsonBlock<T>(raw: string): T | null {
  const fenced = raw.match(/```json\s*([\s\S]*?)\s*```/i) || raw.match(/```\s*([\s\S]*?)\s*```/i)
  const candidate = fenced?.[1]?.trim()
  if (candidate) {
    try {
      return JSON.parse(candidate) as T
    } catch {
      // noop
    }
  }

  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1)) as T
    } catch {
      // noop
    }
  }

  return null
}

function normalizeNode(node: any, index: number): PlannedNode {
  return {
    title: String(node?.title || node?.name || `阶段 ${index + 1}`).trim().slice(0, 80),
    description: String(node?.description || node?.summary || '继续围绕这一节点完成关键概念理解、最小实践与复盘输出。').trim().slice(0, 300),
    kind: String(node?.kind || 'concept').trim().slice(0, 32) || 'concept',
    level: Math.max(1, Math.min(5, Number(node?.level || 1) || 1))
  }
}

export function fallbackTrackPlan(prompt: string): PlannedTrack {
  const subject = prompt.trim().slice(0, 40) || '目标主题'
  return {
    title: subject.length <= 24 ? `${subject} 学习路径` : `${subject.slice(0, 24)}…学习路径`,
    description: `围绕“${subject}”拆解的可执行学习路径，覆盖基础理解、关键机制、工程实践、评估复盘与进阶扩展。`,
    nodes: [
      { title: '基础概念与术语', description: `先建立“${subject}”的核心概念、常见术语和问题边界。`, kind: 'concept', level: 1 },
      { title: '关键机制拆解', description: '把关键流程、输入输出和核心模块拆开理解，形成结构化认知。', kind: 'concept', level: 1 },
      { title: '最小可行实践', description: '完成一轮最小实践，验证前面学到的关键机制与操作路径。', kind: 'practice', level: 2 },
      { title: '评估与问题排查', description: '建立常见问题清单、评估方式和排查思路，避免只停留在概念层面。', kind: 'assessment', level: 2 },
      { title: '进阶专题与扩展', description: '把主线知识扩展到更复杂场景，形成进一步深入的专题方向。', kind: 'advanced', level: 3 }
    ]
  }
}

export function fallbackBranchPlan(nodeTitle: string, prompt?: string): PlannedNode[] {
  const topic = prompt?.trim() || nodeTitle
  return [
    {
      title: `${nodeTitle} 关键问题清单`,
      description: `围绕“${topic}”梳理核心问题、判断标准与常见误区，帮助你快速抓住支线重点。`,
      kind: 'branch',
      level: 2
    },
    {
      title: `${nodeTitle} 最小实验`,
      description: `为“${topic}”设计一轮最小验证实验，把理论理解转成可执行结果。`,
      kind: 'practice',
      level: 2
    }
  ]
}

async function buildTrackPlan(app: FastifyInstance, userId: string, prompt: string): Promise<PlannedTrack> {
  const fallback = fallbackTrackPlan(prompt)
  const messages = [
    {
      role: 'system' as const,
      content: '你是 Kapibala 学习路径规划器。请根据用户目标生成一条中文学习路径。只输出 JSON，不要输出解释文字。JSON 格式必须为 {"title":"...","description":"...","nodes":[{"title":"...","description":"...","kind":"concept|practice|assessment|advanced","level":1}]}。nodes 需要 5 到 8 个主线节点，节点标题简洁，描述必须可执行。'
    },
    {
      role: 'user' as const,
      content: `请为以下学习目标生成学习路径：${prompt}`
    }
  ]
  const expectedRoute = resolveModelRoute({
    scene: 'chat',
    taskInput: messages.map((message) => message.content).join('\n')
  })
  const estimatedInputTokens = estimateMessagesTokens(messages)
  const startedAt = Date.now()

  await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estimatedInputTokens)

  try {
    const result = await routeChatResult(messages, undefined, 'chat')
    const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

    await commitUserAiQuotaUsage(app.prisma, userId, result.route.providerId, totalTokens)
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: result.route.providerId,
      model: result.route.model,
      messages,
      responseText: result.text,
      scene: 'chat',
      source: 'learn.track.generate',
      latencyMs: Date.now() - startedAt,
      status: 'success',
      metadata: {
        routeSource: result.route.source,
        routeReason: result.route.reason,
        complexity: result.route.complexity
      }
    }).catch(() => undefined)

    const parsed = parseJsonBlock<any>(result.text)
    const nodes = Array.isArray(parsed?.nodes)
      ? parsed.nodes.map(normalizeNode).filter((node: PlannedNode) => node.title)
      : []

    if (!nodes.length) return fallback

    return {
      title: String(parsed?.title || fallback.title).trim().slice(0, 80) || fallback.title,
      description: String(parsed?.description || fallback.description).trim().slice(0, 500) || fallback.description,
      nodes: nodes.slice(0, 8)
    }
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: expectedRoute.providerId,
      model: expectedRoute.model,
      messages,
      scene: 'chat',
      source: 'learn.track.generate',
      latencyMs: Date.now() - startedAt,
      status: 'error',
      errorMessage: (error as Error).message,
      metadata: {
        routeSource: expectedRoute.source,
        routeReason: expectedRoute.reason,
        complexity: expectedRoute.complexity
      }
    }).catch(() => undefined)
    return fallback
  }
}

async function buildBranchPlan(app: FastifyInstance, userId: string, trackTitle: string, nodeTitle: string, prompt?: string): Promise<PlannedNode[]> {
  const fallback = fallbackBranchPlan(nodeTitle, prompt)
  const messages = [
    {
      role: 'system' as const,
      content: '你是 Kapibala 学习支线规划器。请围绕给定主线节点生成 2 到 3 个中文支线节点。只输出 JSON，不要输出解释文字。JSON 格式必须为 {"branches":[{"title":"...","description":"...","kind":"branch|practice|reading","level":2}]}。标题简洁，描述必须可执行。'
    },
    {
      role: 'user' as const,
      content: `当前学习路线：${trackTitle}\n当前主线节点：${nodeTitle}\n额外需求：${prompt || '无'}\n请生成适合插入当前节点下的学习支线。`
    }
  ]
  const expectedRoute = resolveModelRoute({
    scene: 'chat',
    taskInput: messages.map((message) => message.content).join('\n')
  })
  const estimatedInputTokens = estimateMessagesTokens(messages)
  const startedAt = Date.now()

  await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estimatedInputTokens)

  try {
    const result = await routeChatResult(messages, undefined, 'chat')
    const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

    await commitUserAiQuotaUsage(app.prisma, userId, result.route.providerId, totalTokens)
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: result.route.providerId,
      model: result.route.model,
      messages,
      responseText: result.text,
      scene: 'chat',
      source: 'learn.branch.generate',
      latencyMs: Date.now() - startedAt,
      status: 'success',
      metadata: {
        routeSource: result.route.source,
        routeReason: result.route.reason,
        complexity: result.route.complexity,
        nodeTitle
      }
    }).catch(() => undefined)

    const parsed = parseJsonBlock<any>(result.text)
    const branches = Array.isArray(parsed?.branches)
      ? parsed.branches.map(normalizeNode).filter((node: PlannedNode) => node.title)
      : []

    return branches.length ? branches.slice(0, 3) : fallback
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: expectedRoute.providerId,
      model: expectedRoute.model,
      messages,
      scene: 'chat',
      source: 'learn.branch.generate',
      latencyMs: Date.now() - startedAt,
      status: 'error',
      errorMessage: (error as Error).message,
      metadata: {
        routeSource: expectedRoute.source,
        routeReason: expectedRoute.reason,
        complexity: expectedRoute.complexity,
        nodeTitle
      }
    }).catch(() => undefined)
    return fallback
  }
}

function mapTrackWithProgress(track: any, progressMap: Map<string, { done: boolean }>) {
  const nodes = track.nodes.map((node: any) => ({
    ...node,
    done: progressMap.get(node.id)?.done || false
  }))
  const doneCount = nodes.filter((node: any) => node.done).length

  return {
    id: track.id,
    title: track.title,
    description: track.description,
    color: track.color,
    progress: nodes.length ? doneCount / nodes.length : 0,
    nodes
  }
}

export function registerLearnRoutes(app: FastifyInstance) {
  app.get('/learn/tracks', { preHandler: app.optionalAuth }, async (req) => {
    const tracks = await app.prisma.learnTrack.findMany({
      orderBy: { orderIndex: 'asc' },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })

    const userId = req.user?.sub
    const progressRows = userId
      ? await app.prisma.learnProgress.findMany({ where: { userId } })
      : []
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )

    return tracks.map((track: (typeof tracks)[number]) => mapTrackWithProgress(track, progressMap))
  })

  app.get('/learn/tracks/:id', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const track = await app.prisma.learnTrack.findUnique({
      where: { id },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })
    if (!track) throw app.httpErrors.notFound()

    const userId = req.user?.sub
    const progressRows = userId
      ? await app.prisma.learnProgress.findMany({
          where: {
            userId,
            nodeId: { in: track.nodes.map((node: (typeof track.nodes)[number]) => node.id) }
          }
        })
      : []
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )

    return mapTrackWithProgress(track, progressMap)
  })

  app.post('/learn/tracks/generate', { preHandler: app.authenticate }, async (req) => {
    const body = generateTrackBody.parse(req.body)
    const plan = await buildTrackPlan(app, req.user!.sub, body.prompt)
    const maxOrder = await app.prisma.learnTrack.aggregate({ _max: { orderIndex: true } })

    const track = await app.prisma.learnTrack.create({
      data: {
        title: plan.title,
        description: plan.description,
        color: '#d4844a',
        orderIndex: (maxOrder._max.orderIndex || 0) + 1,
        nodes: {
          create: plan.nodes.map((node, index) => ({
            title: node.title,
            description: node.description,
            kind: node.kind || 'concept',
            level: node.level || 1,
            orderIndex: index + 1
          }))
        }
      },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })

    return {
      track: {
        id: track.id,
        title: track.title,
        description: track.description,
        color: track.color,
        progress: 0,
        nodes: track.nodes.map((node) => ({ ...node, done: false }))
      },
      route: body.prompt
    }
  })

  app.get('/learn/nodes/:id', async (req) => {
    const id = (req.params as { id: string }).id
    const node = await app.prisma.learnNode.findUnique({ where: { id } })
    if (!node) throw app.httpErrors.notFound()
    return node
  })

  app.post('/learn/nodes/:id/branches', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = generateBranchBody.parse(req.body)
    const node = await app.prisma.learnNode.findUnique({
      where: { id },
      include: { track: true }
    })
    if (!node) throw app.httpErrors.notFound('学习节点不存在')

    const siblingsCount = await app.prisma.learnNode.count({
      where: { trackId: node.trackId, parentId: node.id }
    })

    const branches = await buildBranchPlan(app, req.user!.sub, node.track.title, node.title, body.prompt)
    const created = await Promise.all(branches.map((branch, index) => (
      app.prisma.learnNode.create({
        data: {
          trackId: node.trackId,
          parentId: node.id,
          title: branch.title,
          description: branch.description,
          kind: branch.kind || 'branch',
          level: Math.max(node.level, branch.level || node.level),
          orderIndex: siblingsCount + index + 1
        }
      })
    )))

    return {
      parentId: node.id,
      items: created.map((item) => ({
        ...item,
        done: false
      }))
    }
  })

  app.post('/learn/nodes/:id/complete', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.learnProgress.findUnique({
      where: { userId_nodeId: { userId: req.user!.sub, nodeId: id } }
    })

    if (existing) {
      await app.prisma.learnProgress.update({
        where: { id: existing.id },
        data: { done: true, doneAt: new Date() }
      })
    } else {
      await app.prisma.learnProgress.create({
        data: { userId: req.user!.sub, nodeId: id, done: true, doneAt: new Date() }
      })
    }

    await app.prisma.user.update({
      where: { id: req.user!.sub },
      data: { points: { increment: 10 } }
    })

    const node = await app.prisma.learnNode.findUnique({ where: { id } })
    if (!node) return { progress: 0 }

    const [total, done] = await Promise.all([
      app.prisma.learnNode.count({ where: { trackId: node.trackId } }),
      app.prisma.learnProgress.count({
        where: { userId: req.user!.sub, done: true, node: { trackId: node.trackId } }
      })
    ])

    return { progress: total ? done / total : 0 }
  })
}
