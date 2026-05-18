import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { resolveModelRoute, routeChatResult, routeChatStream } from '../services/ai.js'
import {
  assertUserAiQuotaAvailable,
  commitUserAiQuotaUsage,
  estimateMessagesTokens,
  recordAiUsageLog
} from '../services/ai-metering.js'
import { nextSRSState, scoreToQuality } from '../services/learn-spaced-repetition.js'

const generateTrackBody = z.object({
  prompt: z.string().trim().min(2).max(300)
})

const nodeContentBody = z.object({
  conversationSummary: z.string().trim().max(2000).optional()
})

const generateBranchBody = z.object({
  prompt: z.string().trim().max(300).optional()
})

const quizQuestionSchema = z.object({
  id: z.string().min(1).max(40),
  prompt: z.string().min(1).max(500),
  choices: z.array(z.string().min(1).max(200)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().max(500).optional()
})

const quizAttemptBody = z.object({
  answers: z.array(z.object({
    questionId: z.string().min(1).max(40),
    selectedIndex: z.number().int().min(0).max(5)
  })).min(1).max(20),
  durationMs: z.number().int().min(0).max(3600_000).optional()
})

type QuizQuestion = z.infer<typeof quizQuestionSchema>

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000)
})

const proposeTrackBody = z.object({
  prompt: z.string().trim().min(1).max(300).optional(),
  messages: z.array(chatMessageSchema).max(20).optional()
}).refine((value) => {
  const hasPrompt = typeof value.prompt === 'string' && value.prompt.length > 0
  const hasMessages = Array.isArray(value.messages) && value.messages.length > 0
  return hasPrompt || hasMessages
}, { message: 'prompt 或 messages 至少需要提供一个' })

const confirmTrackBody = z.object({
  originalPrompt: z.string().trim().min(1).max(500),
  conversationSummary: z.string().trim().max(2000).optional().default(''),
  plan: z.object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).optional().default(''),
    nodes: z.array(z.object({
      title: z.string().trim().min(1).max(80),
      description: z.string().trim().max(500).optional().default(''),
      kind: z.string().trim().max(32).optional(),
      level: z.number().int().min(1).max(5).optional()
    })).min(1).max(12)
  })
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

type ProposedTrack = PlannedTrack & {
  reply: string
  ready: boolean
  summary: string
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
  const raw = prompt.trim()
  // 提取核心主题：去掉常见前缀词，只保留核心学习对象
  const cleaned = raw.replace(/^我想[学习了解掌握研究入门]*/g, '').replace(/^帮我[学习规划制定]*/g, '').replace(/^[，。，,. ]+/, '').trim()
  const subject = (cleaned || raw).slice(0, 24) || '目标主题'
  const title = subject.length <= 20 ? `${subject}学习` : `${subject.slice(0, 20)}学习`
  return {
    title,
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

const PROPOSE_SYSTEM_PROMPT =
  '你是 Kapibala 学习路径规划助手，通过多轮对话帮助用户确定学习目标并规划学习路径。请遵循以下要求：\n' +
  '\n' +
  '## 对话策略\n' +
  '1. 第一轮对话时，仔细理解用户描述的学习目标。如果信息不足以生成高质量路径，必须在 reply 中反问用户（例如：当前基础、学习目的、每天可投入时间、偏好理论还是实践等），此时 ready 设为 false，不输出 nodes。\n' +
  '2. 当你判断已获得足够信息（通常 2-4 轮对话后），将 ready 设为 true，并在 reply 中明确告知用户“我已经收集到足够信息，可以为你生成学习目标树了”，同时输出完整的 nodes。\n' +
  '3. 如果用户的第一条消息已经非常清晰完整（明确了目标、基础和期望），你可以直接在第一轮就 ready=true 并输出路径。\n' +
  '4. 如果用户在确认生成后继续对话（如加节点、换顺序、改方向），请在 nodes 中直接反映修改，并在 reply 中说明调整内容，保持 ready=true。\n' +
  '\n' +
  '## 输出格式\n' +
  '只输出 JSON，不要有任何额外说明文字。JSON 结构必须为：\n' +
  '{"ready":false,"reply":"给用户的自然语言回复，可以包含反问、确认或说明"}\n' +
  '或者（信息充足时）：\n' +
  '{"ready":true,"reply":"告知用户方案已就绪，可以确认生成","title":"AI 总结后的主题标题(10-24字)","description":"路径一句话描述","summary":"对话上下文总结，包含用户基础、目标、偏好等关键信息(100-300字)","nodes":[{"title":"...","description":"...","kind":"concept|practice|assessment|advanced","level":1}]}\n' +
  '\n' +
  '## 规则\n' +
  '- title 必须是你对用户学习目标的精炼中文概括（10-24字），不能直接复用用户原始文本\n' +
  '- nodes 为 5-8 个中文主线节点，顺序体现学习进阶，title 简洁(不超过16字)，description 必须可执行\n' +
  '- summary 是对整个对话的总结，包含用户的基础、目标、偏好、约束等关键信息，将用于后续生成每个节点的详细学习内容\n' +
  '- 反问时不要一次问太多问题，每次最多问 1-2 个核心问题\n' +
  '- reply 语气自然、友好、鼓励式，像一个耐心的学习教练'

function buildProposeMessages(messages: Array<{ role: 'user' | 'assistant'; content: string }>) {
  return [
    { role: 'system' as const, content: PROPOSE_SYSTEM_PROMPT },
    ...messages.map((message) => ({ role: message.role, content: message.content }))
  ]
}

function fallbackProposeTrack(lastUserMessage: string): ProposedTrack {
  const base = fallbackTrackPlan(lastUserMessage)
  return {
    ...base,
    ready: true,
    summary: `用户希望学习「${lastUserMessage.trim().slice(0, 60)}」，未提供更多背景信息。`,
    reply: `我先根据「${lastUserMessage.trim().slice(0, 40) || '你的目标'}」给出一版学习路径草案，你可以直接确认，也可以告诉我想强化、删除或调整哪一步。`
  }
}

async function buildProposedTrack(
  app: FastifyInstance,
  userId: string,
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<ProposedTrack> {
  const lastUser = [...messages].reverse().find((message) => message.role === 'user')?.content?.trim() || ''
  const fallback = fallbackProposeTrack(lastUser)

  const chatMessages = buildProposeMessages(messages)
  const expectedRoute = resolveModelRoute({
    scene: 'chat',
    taskInput: chatMessages.map((message) => message.content).join('\n')
  })
  const estimatedInputTokens = estimateMessagesTokens(chatMessages)
  const startedAt = Date.now()

  await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estimatedInputTokens)

  try {
    const result = await routeChatResult(chatMessages, undefined, 'chat')
    const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

    await commitUserAiQuotaUsage(app.prisma, userId, result.route.providerId, totalTokens)
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: result.route.providerId,
      model: result.route.model,
      messages: chatMessages,
      responseText: result.text,
      scene: 'chat',
      source: 'learn.track.propose',
      latencyMs: Date.now() - startedAt,
      status: 'success',
      metadata: {
        routeSource: result.route.source,
        routeReason: result.route.reason,
        complexity: result.route.complexity
      }
    }).catch(() => undefined)

    const parsed = parseJsonBlock<any>(result.text)
    const isReady = parsed?.ready === true
    const reply = String(parsed?.reply || '').trim().slice(0, 800)
    const summary = String(parsed?.summary || '').trim().slice(0, 500)

    // AI 还在反问，不输出 nodes
    if (!isReady) {
      return {
        ready: false,
        reply: reply || '让我再了解一下你的情况……',
        summary: '',
        title: '',
        description: '',
        nodes: []
      }
    }

    // AI 认为信息充足，输出完整路径
    const nodes = Array.isArray(parsed?.nodes)
      ? parsed.nodes.map(normalizeNode).filter((node: PlannedNode) => node.title)
      : []

    if (!nodes.length) {
      // AI 说 ready 但没给 nodes，回退到 fallback
      return { ...fallback, reply: reply || fallback.reply }
    }

    const title = String(parsed?.title || fallback.title).trim().slice(0, 80) || fallback.title
    const description = String(parsed?.description || fallback.description).trim().slice(0, 500) || fallback.description

    return {
      ready: true,
      reply: reply || `我按你的想法整理了一版「${title}」的学习路径草稿，你可以直接确认生成，也可以告诉我想调整哪里。`,
      summary: summary || `用户希望学习「${title}」。`,
      title,
      description,
      nodes: nodes.slice(0, 8)
    }
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: expectedRoute.providerId,
      model: expectedRoute.model,
      messages: chatMessages,
      scene: 'chat',
      source: 'learn.track.propose',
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

async function buildQuizQuestions(
  app: FastifyInstance,
  userId: string,
  nodeTitle: string,
  nodeDescription: string | null,
  trackTitle: string
): Promise<{ questions: QuizQuestion[]; model: string }> {
  const messages = [
    {
      role: 'system' as const,
      content: '你是 Kapibala 学习评估出题专家。请基于给定的学习节点生成 4 道中文单项选择题。' +
        '只输出 JSON，不要输出解释文字。JSON 格式必须为 ' +
        '{"questions":[{"id":"q1","prompt":"...","choices":["A","B","C","D"],"correctIndex":0,"explanation":"..."}]}。' +
        '难度递进：第 1 题考概念辨析，第 2 题考核心原理，第 3 题考实战判断，第 4 题考边界与陷阱。' +
        '每题必须有 4 个长度不超过 60 字的选项，correctIndex 为正确选项索引，explanation 简要说明为什么。'
    },
    {
      role: 'user' as const,
      content: `学习路线：${trackTitle}\n当前节点：${nodeTitle}\n节点描述：${nodeDescription || '（无）'}\n请生成评估测验。`
    }
  ]
  const expectedRoute = resolveModelRoute({
    scene: 'chat',
    taskInput: messages.map((m) => m.content).join('\n')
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
      source: 'learn.quiz.generate',
      latencyMs: Date.now() - startedAt,
      status: 'success',
      metadata: { nodeTitle }
    }).catch(() => undefined)

    const parsed = parseJsonBlock<{ questions: unknown }>(result.text)
    const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : []

    const questions: QuizQuestion[] = []
    for (let i = 0; i < rawQuestions.length && questions.length < 6; i++) {
      const raw: any = rawQuestions[i]
      const candidate = {
        id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 40) : `q${i + 1}`,
        prompt: typeof raw?.prompt === 'string' ? raw.prompt.trim() : '',
        choices: Array.isArray(raw?.choices) ? raw.choices.map((c: any) => String(c).trim()).filter(Boolean) : [],
        correctIndex: Number.isInteger(raw?.correctIndex) ? raw.correctIndex : 0,
        explanation: typeof raw?.explanation === 'string' ? raw.explanation.trim().slice(0, 500) : undefined
      }
      const validated = quizQuestionSchema.safeParse(candidate)
      if (validated.success && validated.data.correctIndex < validated.data.choices.length) {
        questions.push(validated.data)
      }
    }

    if (questions.length < 2) throw new Error('quiz_invalid_response')
    return { questions, model: result.route.model }
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: expectedRoute.providerId,
      model: expectedRoute.model,
      messages,
      scene: 'chat',
      source: 'learn.quiz.generate',
      latencyMs: Date.now() - startedAt,
      status: 'error',
      errorMessage: (error as Error).message,
      metadata: { nodeTitle }
    }).catch(() => undefined)
    throw error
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
    originalPrompt: track.originalPrompt ?? null,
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
        originalPrompt: body.prompt,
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
        originalPrompt: track.originalPrompt,
        nodes: track.nodes.map((node) => ({ ...node, done: false }))
      },
      route: body.prompt
    }
  })

  app.post('/learn/tracks/propose', { preHandler: app.authenticate }, async (req) => {
    const body = proposeTrackBody.parse(req.body)
    const history = body.messages || []
    const messages = [...history]
    if (body.prompt) {
      const last = messages[messages.length - 1]
      if (!last || last.role !== 'user' || last.content.trim() !== body.prompt.trim()) {
        messages.push({ role: 'user', content: body.prompt })
      }
    }
    if (!messages.length) {
      throw app.httpErrors.badRequest('至少需要一条用户消息')
    }

    const originalPrompt = messages.find((message) => message.role === 'user')?.content?.trim() || body.prompt || ''
    const proposal = await buildProposedTrack(app, req.user!.sub, messages)

    return {
      originalPrompt,
      ready: proposal.ready,
      reply: proposal.reply,
      summary: proposal.summary,
      plan: proposal.ready ? {
        title: proposal.title,
        description: proposal.description,
        nodes: proposal.nodes
      } : null
    }
  })

  app.post('/learn/tracks/confirm', { preHandler: app.authenticate }, async (req) => {
    const body = confirmTrackBody.parse(req.body)
    const maxOrder = await app.prisma.learnTrack.aggregate({ _max: { orderIndex: true } })

    const track = await app.prisma.learnTrack.create({
      data: {
        title: body.plan.title,
        description: body.plan.description,
        color: '#d4844a',
        orderIndex: (maxOrder._max.orderIndex || 0) + 1,
        originalPrompt: body.originalPrompt,
        conversationSummary: body.conversationSummary || null,
        nodes: {
          create: body.plan.nodes.map((node, index) => ({
            title: node.title,
            description: node.description || '',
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
        originalPrompt: track.originalPrompt,
        conversationSummary: track.conversationSummary,
        nodes: track.nodes.map((node) => ({ ...node, done: false }))
      }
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

  app.post('/learn/nodes/:id/complete', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const userId = req.user!.sub

    // Quiz gating: if a quiz exists, user must have a passing attempt
    const quiz = await app.prisma.learnNodeQuiz.findUnique({
      where: { nodeId: id },
      select: { id: true, passScore: true }
    })
    if (quiz) {
      const passedAttempt = await app.prisma.learnQuizAttempt.findFirst({
        where: { userId, quizId: quiz.id, passed: true },
        orderBy: { createdAt: 'desc' },
        select: { score: true, createdAt: true }
      })
      if (!passedAttempt) {
        reply.code(403)
        return {
          code: 'QUIZ_REQUIRED',
          message: '需要先通过本节点的测验才能标记完成',
          passScore: quiz.passScore
        }
      }
    }

    const existing = await app.prisma.learnProgress.findUnique({
      where: { userId_nodeId: { userId, nodeId: id } }
    })

    if (existing) {
      await app.prisma.learnProgress.update({
        where: { id: existing.id },
        data: { done: true, doneAt: new Date() }
      })
    } else {
      await app.prisma.learnProgress.create({
        data: { userId, nodeId: id, done: true, doneAt: new Date() }
      })
    }

    await app.prisma.user.update({
      where: { id: userId },
      data: { points: { increment: 10 } }
    })

    const node = await app.prisma.learnNode.findUnique({ where: { id } })
    if (!node) return { progress: 0 }

    const [total, done] = await Promise.all([
      app.prisma.learnNode.count({ where: { trackId: node.trackId } }),
      app.prisma.learnProgress.count({
        where: { userId, done: true, node: { trackId: node.trackId } }
      })
    ])

    return { progress: total ? done / total : 0 }
  })

  // -------- Quiz: generation + attempt + review queue --------

  app.get('/learn/nodes/:id/quiz', { preHandler: app.optionalAuth }, async (req) => {
    const id = (req.params as { id: string }).id
    const quiz = await app.prisma.learnNodeQuiz.findUnique({ where: { nodeId: id } })
    if (!quiz) return { quiz: null }

    // Strip correctIndex/explanation when serving to the test-taker
    const userId = req.user?.sub
    const questions = Array.isArray(quiz.questions) ? (quiz.questions as any[]) : []
    return {
      quiz: {
        id: quiz.id,
        nodeId: quiz.nodeId,
        passScore: quiz.passScore,
        generatedBy: quiz.generatedBy,
        createdAt: quiz.createdAt,
        questions: questions.map((q) => ({
          id: q.id,
          prompt: q.prompt,
          choices: q.choices
        }))
      },
      myLastAttempt: userId
        ? await app.prisma.learnQuizAttempt.findFirst({
            where: { userId, quizId: quiz.id },
            orderBy: { createdAt: 'desc' },
            select: { id: true, score: true, passed: true, createdAt: true }
          })
        : null
    }
  })

  app.post('/learn/nodes/:id/quiz/generate', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const userId = req.user!.sub

    const node = await app.prisma.learnNode.findUnique({
      where: { id },
      include: { track: { select: { title: true } } }
    })
    if (!node) throw app.httpErrors.notFound('节点不存在')

    try {
      const { questions, model } = await buildQuizQuestions(
        app,
        userId,
        node.title,
        node.description,
        node.track.title
      )

      const quiz = await app.prisma.learnNodeQuiz.upsert({
        where: { nodeId: id },
        create: {
          nodeId: id,
          questions: questions as any,
          generatedBy: 'ai',
          model
        },
        update: {
          questions: questions as any,
          generatedBy: 'ai',
          model
        }
      })

      return {
        id: quiz.id,
        nodeId: quiz.nodeId,
        passScore: quiz.passScore,
        questionCount: questions.length,
        questions: questions.map((q) => ({ id: q.id, prompt: q.prompt, choices: q.choices }))
      }
    } catch (err) {
      reply.code(502)
      return { code: 'QUIZ_GENERATION_FAILED', message: '测验生成失败，请稍后重试' }
    }
  })

  app.post('/learn/nodes/:id/quiz/attempt', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = quizAttemptBody.parse(req.body)
    const userId = req.user!.sub

    const quiz = await app.prisma.learnNodeQuiz.findUnique({ where: { nodeId: id } })
    if (!quiz) throw app.httpErrors.notFound('该节点尚未生成测验')

    const questions = (quiz.questions as any[]) || []
    const questionMap = new Map<string, any>(questions.map((q: any) => [q.id, q]))

    let correct = 0
    const gradedAnswers = body.answers.map((ans) => {
      const q = questionMap.get(ans.questionId)
      const isCorrect = q && q.correctIndex === ans.selectedIndex
      if (isCorrect) correct++
      return {
        questionId: ans.questionId,
        selectedIndex: ans.selectedIndex,
        correct: Boolean(isCorrect),
        explanation: q?.explanation ?? null
      }
    })

    const score = questions.length ? Math.round((correct / questions.length) * 100) : 0
    const passed = score >= quiz.passScore

    const attempt = await app.prisma.learnQuizAttempt.create({
      data: {
        userId,
        quizId: quiz.id,
        nodeId: id,
        answers: gradedAnswers as any,
        score,
        passed,
        durationMs: body.durationMs ?? null
      }
    })

    // On pass: update SM-2 spaced repetition state for this node
    if (passed) {
      const quality = scoreToQuality(score)
      const prev = await app.prisma.learnProgress.findUnique({
        where: { userId_nodeId: { userId, nodeId: id } }
      })
      const srs = nextSRSState(
        {
          easeFactor:   prev?.easeFactor   ?? 2.5,
          intervalDays: prev?.intervalDays ?? 0,
          repetitions:  prev?.repetitions  ?? 0
        },
        quality
      )
      await app.prisma.learnProgress.upsert({
        where: { userId_nodeId: { userId, nodeId: id } },
        create: {
          userId,
          nodeId: id,
          done: false, // user still needs to call /complete to mark done; but SRS is tracked
          easeFactor: srs.easeFactor,
          intervalDays: srs.intervalDays,
          repetitions: srs.repetitions,
          nextReviewAt: srs.nextReviewAt,
          lastQuizScore: score
        },
        update: {
          easeFactor: srs.easeFactor,
          intervalDays: srs.intervalDays,
          repetitions: srs.repetitions,
          nextReviewAt: srs.nextReviewAt,
          lastQuizScore: score
        }
      })
    }

    return {
      attemptId: attempt.id,
      score,
      passed,
      passScore: quiz.passScore,
      total: questions.length,
      correct,
      results: gradedAnswers
    }
  })

  app.get('/learn/review/due', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const now = new Date()
    const items = await app.prisma.learnProgress.findMany({
      where: {
        userId,
        nextReviewAt: { not: null, lte: now }
      },
      orderBy: { nextReviewAt: 'asc' },
      take: 50,
      include: {
        node: {
          select: {
            id: true,
            title: true,
            description: true,
            trackId: true,
            track: { select: { id: true, title: true } }
          }
        }
      }
    })
    return {
      items: items.map((p) => ({
        nodeId: p.nodeId,
        title: p.node.title,
        description: p.node.description,
        track: p.node.track,
        nextReviewAt: p.nextReviewAt,
        intervalDays: p.intervalDays,
        repetitions: p.repetitions,
        easeFactor: p.easeFactor,
        lastQuizScore: p.lastQuizScore
      }))
    }
  })

  // ── 节点内容 AI 生成（SSE 流式，携带对话摘要作为上下文）──
  app.post('/learn/nodes/:id/content', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = nodeContentBody.parse(req.body)
    const node = await app.prisma.learnNode.findUnique({
      where: { id },
      include: { track: true }
    })
    if (!node) throw app.httpErrors.notFound('学习节点不存在')
    const conversationSummary = body.conversationSummary || (node as any).track?.conversationSummary || ''
    const isMainNode = !node.parentId
    const systemPrompt = isMainNode
      ? (
        '你是 Kapibala 高质量学习内容生成器。请为指定的主线学习节点生成深度、结构化的学习内容。\n' +
        '目标：生成的内容应让用户花 10-30 分钟认真阅读和学习，内容要有实质性的教学价值。\n' +
        '\n' +
        '输出 JSON 结构：\n' +
        '{\n' +
        '  "subtitle": "本节核心问题一句话概括（30-60字）",\n' +
        '  "overview": "本节导读，说明为什么这个主题重要、学完后能获得什么能力（100-200字）",\n' +
        '  "sections": [\n' +
        '    {\n' +
        '      "heading": "小节标题",\n' +
        '      "content": "该小节的详细讲解内容，要求深入浅出、举例说明、逻辑清晰（300-600字）",\n' +
        '      "keyPoints": ["本小节的重点总结，每条 20-50 字"]\n' +
        '    }\n' +
        '  ],\n' +
        '  "practiceExercises": [\n' +
        '    {\n' +
        '      "type": "thinking|编程|analysis|design",\n' +
        '      "title": "练习标题",\n' +
        '      "description": "练习说明，包含具体要求和预期产出（50-150字）",\n' +
        '      "hints": ["提示1", "提示2"]\n' +
        '    }\n' +
        '  ],\n' +
        '  "summary": "本节总结，串联所有小节的核心要点，帮助用户建立整体认知（150-300字）",\n' +
        '  "nextSteps": ["学完本节后的建议下一步，每条 20-40 字"],\n' +
        '  "commonMistakes": ["学习过程中常见的误区或坑，每条 30-60 字"],\n' +
        '  "deepDiveQuestions": ["引导深入思考的问题，每个 20-50 字"]\n' +
        '}\n' +
        '\n' +
        '规则：\n' +
        '- sections 必须有 3-5 个小节，每个小节 content 不少于 300 字，总内容量不少于 1500 字\n' +
        '- 每个 section 的 keyPoints 有 2-4 条\n' +
        '- practiceExercises 有 2-3 个练习，难度递进\n' +
        '- commonMistakes 有 2-4 条\n' +
        '- deepDiveQuestions 有 2-3 个\n' +
        '- nextSteps 有 2-3 条\n' +
        '- 内容要有实质性的教学价值，不要空洞的套话，要有具体的例子、类比、原理解释\n' +
        '- 根据用户背景调整语言难度和深度，如果是初学者多用类比和生活例子，如果是进阶者直接深入原理\n' +
        '- 只输出 JSON，不要有任何额外说明文字'
      )
      : (
        '你是 Kapibala 高质量学习内容生成器。请为指定的支线学习节点生成深度、结构化的学习内容。\n' +
        '目标：支线节点内容应让用户花约 10 分钟认真阅读和学习（简单主题可略短，复杂主题可略长）。\n' +
        '\n' +
        '输出 JSON 结构：\n' +
        '{\n' +
        '  "subtitle": "本节核心问题一句话概括（20-40字）",\n' +
        '  "overview": "本节导读，说明学习这个支线的目的和价值（60-120字）",\n' +
        '  "sections": [\n' +
        '    {\n' +
        '      "heading": "小节标题",\n' +
        '      "content": "该小节的详细讲解内容（200-400字）",\n' +
        '      "keyPoints": ["本小节的重点总结"]\n' +
        '    }\n' +
        '  ],\n' +
        '  "practiceExercises": [\n' +
        '    {\n' +
        '      "type": "thinking|编程|analysis",\n' +
        '      "title": "练习标题",\n' +
        '      "description": "练习说明（50-100字）"\n' +
        '    }\n' +
        '  ],\n' +
        '  "summary": "本节总结（80-150字）",\n' +
        '  "nextSteps": ["建议下一步"]\n' +
        '}\n' +
        '\n' +
        '规则：\n' +
        '- sections 有 2-3 个小节，每个小节 content 不少于 200 字，总内容量不少于 600 字\n' +
        '- practiceExercises 有 1-2 个\n' +
        '- 内容要有实质性的教学价值，不要空洞的套话\n' +
        '- 根据用户背景调整语言难度\n' +
        '- 只输出 JSON，不要有任何额外说明文字'
      )
    const userContent = [
      `学习路线：${node.track.title}`,
      `当前节点：${node.title}`,
      `节点类型：${isMainNode ? '主线节点（需要深度内容，10-30分钟阅读量）' : '支线节点（约10分钟阅读量）'}`,
      node.description ? `节点说明：${node.description}` : '',
      node.kind ? `节点风格：${node.kind}` : '',
      conversationSummary ? `用户学习背景（来自对话）：${conversationSummary}` : ''
    ].filter(Boolean).join('\n')
    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'user' as const, content: userContent }
    ]
    const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: userContent })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()
    const abortController = new AbortController()
    req.raw.on('close', () => abortController.abort())
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    const send = (event: Record<string, unknown>) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
    }
    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user!.sub, expectedRoute.providerId, estimatedInputTokens)
      const { route, iterator, getText } = routeChatStream(messages, undefined, 'chat', abortController.signal)
      send({ route })
      for await (const chunk of iterator) {
        if (abortController.signal.aborted) break
        if (chunk.delta) send({ delta: chunk.delta })
        if (chunk.done) break
      }
      const responseText = getText()
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(responseText.length / 4))
      await commitUserAiQuotaUsage(app.prisma, req.user!.sub, route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: route.providerId,
        model: route.model,
        messages,
        responseText,
        scene: 'chat',
        source: 'learn.node.content',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity }
      }).catch(() => undefined)
      send({ done: true })
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages,
        scene: 'chat',
        source: 'learn.node.content',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity }
      }).catch(() => undefined)
      send({ error: (error as Error).message })
    } finally {
      try { reply.raw.end() } catch { /* ignore */ }
    }
  })

  // ── propose 流式接口（SSE，逐字输出 reply，最后推送 plan）──
  app.post('/learn/tracks/propose/stream', { preHandler: app.authenticate }, async (req, reply) => {
    const body = proposeTrackBody.parse(req.body)
    const history = body.messages || []
    const messages = [...history]
    if (body.prompt) {
      const last = messages[messages.length - 1]
      if (!last || last.role !== 'user' || last.content.trim() !== body.prompt.trim()) {
        messages.push({ role: 'user', content: body.prompt })
      }
    }
    if (!messages.length) throw app.httpErrors.badRequest('至少需要一条用户消息')
    const originalPrompt = messages.find((m) => m.role === 'user')?.content?.trim() || body.prompt || ''
    const abortController = new AbortController()
    req.raw.on('close', () => abortController.abort())
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    const send = (event: Record<string, unknown>) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
    }
    const chatMessages = buildProposeMessages(messages)
    const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: chatMessages.map((m) => m.content).join('\n') })
    const estimatedInputTokens = estimateMessagesTokens(chatMessages)
    const startedAt = Date.now()
    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user!.sub, expectedRoute.providerId, estimatedInputTokens)
      const { route, iterator, getText } = routeChatStream(chatMessages, undefined, 'chat', abortController.signal)
      for await (const chunk of iterator) {
        if (abortController.signal.aborted) break
        if (chunk.delta) send({ delta: chunk.delta })
        if (chunk.done) break
      }
      const responseText = getText()
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(responseText.length / 4))
      await commitUserAiQuotaUsage(app.prisma, req.user!.sub, route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: route.providerId,
        model: route.model,
        messages: chatMessages,
        responseText,
        scene: 'chat',
        source: 'learn.track.propose.stream',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity }
      }).catch(() => undefined)
      // 解析 JSON，推送 plan
      const parsed = parseJsonBlock<any>(responseText)
      const isReady = parsed?.ready === true
      const replyText = String(parsed?.reply || '').trim().slice(0, 800)
      const summaryText = String(parsed?.summary || '').trim().slice(0, 500)

      if (!isReady) {
        // AI 还在反问，不输出 plan
        send({
          done: true,
          originalPrompt,
          ready: false,
          reply: replyText || '让我再了解一下你的情况……',
          summary: '',
          plan: null
        })
      } else {
        const nodes = Array.isArray(parsed?.nodes)
          ? parsed.nodes.map(normalizeNode).filter((n: PlannedNode) => n.title)
          : []
        const fallback = fallbackProposeTrack(originalPrompt)
        const title = String(parsed?.title || fallback.title).trim().slice(0, 80) || fallback.title
        const description = String(parsed?.description || fallback.description).trim().slice(0, 500)
        send({
          done: true,
          originalPrompt,
          ready: true,
          reply: replyText || `我按你的想法整理了一版「${title}」的学习路径草稿，你可以直接确认生成，也可以告诉我想调整哪里。`,
          summary: summaryText || `用户希望学习「${title}」。`,
          plan: nodes.length ? { title, description, nodes: nodes.slice(0, 8) } : null
        })
      }
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages: chatMessages,
        scene: 'chat',
        source: 'learn.track.propose.stream',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity }
      }).catch(() => undefined)
      send({ error: (error as Error).message })
    } finally {
      try { reply.raw.end() } catch { /* ignore */ }
    }
  })
}
