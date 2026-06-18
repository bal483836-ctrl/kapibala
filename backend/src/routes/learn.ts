import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { resolveModelRoute, routeChatResult, routeChatStream } from '../services/ai.js'
import {
  assertUserAiQuotaAvailable,
  commitUserAiQuotaUsage,
  estimateMessagesTokens,
  recordAiUsageLog
} from '../services/ai-metering.js'

const generateTrackBody = z.object({
  prompt: z.string().trim().min(2).max(300)
})

const nodeContentBody = z.object({
  conversationSummary: z.string().trim().max(2000).optional(),
  // 强制重新生成（忽略缓存，重新调用 AI 并覆盖入库）
  force: z.boolean().optional()
})

const generateWidgetBody = z.object({
  widgetType: z.enum(['simulation', 'diagram', 'code', 'mindmap']),
  widgetOutline: z.record(z.unknown()),
  nodeContext: z.string().trim().max(3000).optional()
})

const deepDiveBody = z.object({
  index: z.number().int().min(0).max(20),
  force: z.boolean().optional()
})

const generateBranchBody = z.object({
  prompt: z.string().trim().max(300).optional()
})

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000)
})

// 用户在规划对话中带上的附件（前端把已抽取的文本或图片 dataUrl 一起发上来）
const attachmentSchema = z.object({
  kind: z.enum(['text', 'image']),
  filename: z.string().trim().max(200).optional(),
  // 文本附件：已在前端抽好（最大 ~60k 字符，约 15k tokens 上限保护）
  text: z.string().max(60_000).optional(),
  // 图片附件：data:image/...;base64,xxx 形式
  dataUrl: z.string().max(8_000_000).optional()
}).refine((v) => (v.kind === 'text' && typeof v.text === 'string') || (v.kind === 'image' && typeof v.dataUrl === 'string'), {
  message: 'attachment 缺少必需字段'
})

const lockedNodeSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional().default(''),
  kind: z.string().trim().max(32).optional(),
  level: z.number().int().min(1).max(5).optional()
})

const proposeTrackBody = z.object({
  prompt: z.string().trim().min(1).max(300).optional(),
  messages: z.array(chatMessageSchema).max(20).optional(),
  lockedNodes: z.array(lockedNodeSchema).max(20).optional(),
  attachments: z.array(attachmentSchema).max(5).optional()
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
    })).min(1).max(20)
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
  options?: string[]
}

function extractOptions(parsed: any): string[] {
  if (!parsed || !Array.isArray(parsed.options)) return []
  return parsed.options
    .map((o: any) => String(o ?? '').trim())
    .filter((o: string) => o.length > 0 && o.length <= 64)
    .slice(0, 4)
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
      title: `${nodeTitle} 深入探索`,
      description: `围绕"${topic}"梳理核心问题与关键实践，帮助你从多角度深入理解并验证所学。`,
      kind: 'branch',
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
      nodes: nodes.slice(0, 15)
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
  '## 附件处理\n' +
  '- 用户消息中可能携带附件：\n' +
  '  1. 文本附件以 `---\n[附件文件：xxx]\n...内容...\n[/附件文件]\n---` 的形式注入在用户消息开头（来自 PDF / Word / TXT / 代码 / md 等）\n' +
  '  2. 图片附件以多模态形式直接附在消息上（请实际查看图片内容）\n' +
  '- 附件代表用户希望基于此规划学习路径或提供学习背景（例如：简历、已有笔记、教学大纲、代码仓库截图、教材截图等）\n' +
  '- 主动从附件中提取关键信息（用户基础、已掌握内容、想深入的方向、领域术语等）来定制 title 与 nodes，不要让附件白送\n' +
  '- 但仍然遵守首句权重规则：title 围绕用户**文本**最早出现的具体学习对象命名；附件用于补充背景与细化方向\n' +
  '\n' +
  '## 对话策略\n' +
  '1. 第一轮对话时，仔细理解用户描述的学习目标。若信息不足以生成高质量路径，必须在 reply 中反问，此时 ready 设为 false，不输出 nodes。\n' +
  '2. 反问要"承上启下"：先用一句话复述/确认你对用户上一轮回答的理解（例如"明白了，你目标是做数据分析，平时主要是碎片化时间学习"），再提出下一个问题。这能让用户感到被认真倾听，避免重复反问已经回答过的问题。\n' +
  '3. **不要在已经回答过的问题上重复反问**。回顾全部对话历史，确认哪些信息（基础、目标、时间、偏好）已经获取，仅就缺失项发问。\n' +
  '4. 反问问题要"具体、收敛、可选项化"：不要问"你想怎么学"这种开放问题；优先给出 2-3 个选项让用户挑（例如"你想偏理论还是偏实战？A 理论为主 / B 实战为主 / C 平衡"）。\n' +
  '5. 当你判断已获得足够信息（通常 2-4 轮对话后），将 ready 设为 true，并在 reply 中明确告知用户"我已经收集到足够信息，可以为你生成学习目标树了"，并**在 reply 结尾轻量提示**：之后在每个节点学习页底部可以点"✦ 生成测验"自测一下掌握情况（不要长篇大论，一两句即可）；同时输出完整的 nodes。\n' +
  '6. 如果用户的第一条消息已经非常清晰完整（明确了目标、基础和期望），你可以直接在第一轮就 ready=true 并输出路径。\n' +
  '7. 如果用户在确认生成后继续对话（如加节点、换顺序、改方向），请在 nodes 中直接反映修改，并在 reply 中说明调整内容，保持 ready=true。\n' +
  '8. 用户若用"嗯/好/可以/随便"等模糊回应，主动给出默认建议并询问是否接受，而不是再次反问。\n' +
  '\n' +
  '## 时间形态（重要，替代"每天学多久"）\n' +
  '- **不要询问用户"每天能学多长时间 / 每天投入多少分钟"这类时长问题。** 改为了解用户的**时间形态**：是以"碎片化时间"为主（通勤、排队、课间等零散十几分钟），还是经常有"大块完整时间"（能一次专注 1 小时以上）。\n' +
  '- 反问时用可选项化方式，例如："你平时主要用什么样的时间来学？" → ["碎片化时间为主","有大块完整时间","两者都有"]。\n' +
  '- 这个判断只影响"目标拆解的粗细"和"每个节点内容的长短"，不影响你正常的反问节奏。\n' +
  '- **必须把判断结果明确写进 summary**，用固定措辞之一收尾：「时间形态：碎片化」或「时间形态：大块时间」或「时间形态：混合」，便于后续生成节点内容时套用。\n' +
  '- 节点拆解随时间形态调整：\n' +
  '    · 碎片化 → 目标拆得更细，主线节点数量偏多（约 14-20 个），每个节点内容更短小（对应单次 15-30 分钟可学完）。\n' +
  '    · 大块时间 → 节点更聚合、更深入，主线节点数量偏少（约 8-12 个），每个节点内容更厚实（对应单次 30 分钟以上）。\n' +
  '    · 混合 / 未知 → 用默认粒度（约 10-15 个节点）。\n' +
  '    · 无论哪种形态，分支（支线）节点都保持轻量，单个约 10-15 分钟内容，不随主线形态放大。\n' +
  '\n' +
  '## 输出格式（极其重要）\n' +
  '**每一轮回复（不管是第一轮、反问轮、还是最终给出方案）都必须只输出 JSON，绝对不能输出任何 JSON 以外的文字、解释、思考过程或 Markdown。**\n' +
  'JSON 结构必须为以下两种之一：\n' +
  '{"ready":false,"reply":"给用户的自然语言回复，可以包含反问、确认或说明","options":["可选答案1","可选答案2","可选答案3"]}\n' +
  '或者（信息充足时）：\n' +
  '{"ready":true,"reply":"告知用户方案已就绪，可以确认生成","title":"AI 总结后的主题标题(10-24字)","description":"路径一句话描述","summary":"对话上下文总结，包含用户基础、目标、偏好等关键信息(100-300字)","nodes":[{"title":"...","description":"...","kind":"concept|practice|assessment|advanced","level":1}]}\n' +
  '\n' +
  '**options 字段（任何轮次都可使用）**：当你的回复（无论是反问、确认、调整方案）适合让用户从一组候选答案/动作里选时，输出 2-4 个简短选项（每个不超过 16 字）到 options，前端会把它们渲染为可点击的按钮。常见使用场景：\n' +
  '- ready=false 反问轮："你的基础是？" → ["完全零基础","写过 1-2 个项目","有一定经验"]\n' +
  '- ready=true 方案确认/调整轮："方案给你了，可以这样继续优化" → ["加一节实战项目","换成偏理论","顺序调整一下","看起来不错"]\n' +
  '- **强制规则:只要你这一轮的回复里给出了让用户挑选的选项(无论二选一还是多选),就【必须】把这些选项放进 options 数组;并且 reply 正文里【禁止】再用 "A. / B. / C." 或 "1. / 2. / 3." 这类方式罗列同样的选项——reply 只保留提问句本身,具体候选项一律交给 options 渲染成按钮。** 每个选项尽量简短(不超过 20 字)。\n' +
  '- 只有真正的开放性问题(如"还有什么想补充的吗？")才不给 options。\n' +
  '\n' +
  '## 规则\n' +
  '- 即使在多轮对话中、用户只是闲聊或追问，你的回答仍然必须是上述 JSON 结构（把回复内容放进 reply 字段）\n' +
  '- title 生成规则（极其重要）：\n' +
  '    a) **用户的第一条消息是判断学习主题的最强信号**，title 必须主要围绕第一条消息里出现的具体学习对象（如某门语言、某个技术、某个领域）来命名，后续消息只用来补充上下文而不应让标题方向漂移\n' +
  '    b) **例外**：若第一条消息全部是寒暄、客套或没有任何具体学习方向的废话（例如"你好"、"在吗"、"帮我规划一下"、"我想学点东西"、"随便推荐"、"你能干嘛"等），则忽略它，改用后续消息里第一次出现的具体学习方向来命名\n' +
  '    c) 输出的是你对该主题的精炼中文概括（10-24 字），不能直接照搬用户原文，但核心关键词（语言名、技术名、领域名）必须保留\n' +
  '- nodes 为中文主线节点，数量按上文「时间形态」决定（碎片化约 14-20 个、大块约 8-12 个、混合/未知约 10-15 个），顺序体现学习进阶且粒度足够细（每个节点是一个独立可学习的小阶段），title 简洁(不超过16字)，description 必须可执行\n' +
  '- summary 是对整个对话的总结，包含用户的基础、目标、偏好、约束等关键信息，将用于后续生成每个节点的详细学习内容\n' +
  '- 反问时不要一次问太多问题，每次最多问 1-2 个核心问题\n' +
  '- reply 字段语气自然、友好、鼓励式，像一个耐心的学习教练\n' +
  '\n' +
  '## 锁定节点（重要）\n' +
  '- 如果用户消息中包含"以下节点已锁定，请保留"的说明，那么你输出的 nodes 数组必须**原样包含这些锁定节点**（title 与 description 完全保持不变，顺序也不能颠倒），你只能在它们之间或前后插入、删除、调整**未锁定的节点**\n' +
  '- 在保留锁定节点的前提下，让最终 nodes 数量仍然达到 10-15 个'

// 稳健地从 AI 响应中提取对话回复文本。
// 当 LLM 在多轮对话中没有严格按 JSON 输出（直接回了自然语言），
// 我们应当把整段响应当作 reply，而不是丢掉它换成兜底字符串。
function extractReplyFromAi(responseText: string, parsed: any): string {
  if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
    return parsed.reply.trim().slice(0, 800)
  }
  const cleaned = String(responseText || '')
    .replace(/```[a-zA-Z]*\n?[\s\S]*?```/g, ' ')
    .replace(/\{[\s\S]*\}/g, ' ')
    .replace(/[​‌‍﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 800)
}

type ProposeAttachment = z.infer<typeof attachmentSchema>

// 把文本附件（PDF/DOC/TXT/MD/代码已在前端抽好的文本）注入到最后一条 user 消息里
// 图片附件留给单独的 multimodal 构造步骤
function injectTextAttachments(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  attachments: ProposeAttachment[]
) {
  const textAtts = attachments.filter((a) => a.kind === 'text' && a.text)
  if (!textAtts.length) return messages
  const result = messages.map((m) => ({ ...m }))
  // 找到最后一条 user 消息，把附件内容拼在它前面（用 fence 标记便于模型识别）
  for (let i = result.length - 1; i >= 0; i--) {
    if (result[i].role === 'user') {
      const fenced = textAtts.map((att) => {
        const label = att.filename || 'attachment'
        const text = (att.text || '').trim()
        return `---\n[附件文件：${label}]\n${text}\n[/附件文件]\n---`
      }).join('\n')
      result[i].content = `${fenced}\n\n${result[i].content}`
      return result
    }
  }
  return result
}

// 构造支持图片的多模态消息数组（OpenAI Chat Completions vision 格式）
// 最后一条 user 消息变成 content: [{type:'text',text}, {type:'image_url',image_url:{url}}, ...]
function buildMultimodalMessages(
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
  imageAttachments: ProposeAttachment[]
): any[] {
  const result: any[] = messages.map((m) => ({ ...m }))
  for (let i = result.length - 1; i >= 0; i--) {
    if (result[i].role === 'user') {
      const textPart = { type: 'text', text: result[i].content }
      const imageParts = imageAttachments
        .filter((a) => a.kind === 'image' && a.dataUrl)
        .map((a) => ({ type: 'image_url', image_url: { url: a.dataUrl as string } }))
      result[i] = { role: 'user', content: [textPart, ...imageParts] }
      return result
    }
  }
  // 没有 user 消息（理论上不会发生）—— 把图片附在新建 user 消息上
  result.push({
    role: 'user',
    content: [
      { type: 'text', text: '请基于以下图片帮我规划学习路径。' },
      ...imageAttachments.filter((a) => a.kind === 'image' && a.dataUrl).map((a) => ({
        type: 'image_url',
        image_url: { url: a.dataUrl as string }
      }))
    ]
  })
  return result
}

function buildLockedNodesInstruction(locked?: PlannedNode[]): string {
  if (!locked || !locked.length) return ''
  const lines = locked.map((node, index) =>
    `${index + 1}. ${node.title}${node.description ? ` —— ${node.description}` : ''}`
  ).join('\n')
  return (
    '以下节点已锁定，请保留，原样输出（title 与 description 不可改动，相对顺序不可颠倒），' +
    '其它未锁定节点你可以自由地增删、调整或重新排序，使整体路径仍然合理且达到 10-15 个：\n' +
    lines
  )
}

function buildProposeMessages(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  lockedNodes?: PlannedNode[]
) {
  const lockedInstruction = buildLockedNodesInstruction(lockedNodes)
  const result: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: PROPOSE_SYSTEM_PROMPT }
  ]
  if (lockedInstruction) {
    result.push({ role: 'system', content: lockedInstruction })
  }
  for (const message of messages) {
    result.push({ role: message.role, content: message.content })
  }
  return result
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
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  lockedNodes?: PlannedNode[],
  attachments?: ProposeAttachment[]
): Promise<ProposedTrack> {
  const lastUser = [...messages].reverse().find((message) => message.role === 'user')?.content?.trim() || ''
  const fallback = fallbackProposeTrack(lastUser)

  const atts = attachments || []
  const messagesWithText = atts.length ? injectTextAttachments(messages, atts) : messages
  const baseChatMessages = buildProposeMessages(messagesWithText, lockedNodes)
  const imageAtts = atts.filter((a) => a.kind === 'image' && a.dataUrl)
  const hasImages = imageAtts.length > 0
  // 含图片时强制走 OpenAI vision；模型 hint 'gpt-4o-mini' 命中 OpenAI 提供商
  const modelHint = hasImages ? 'gpt-4o-mini' : undefined
  const chatMessages: any[] = hasImages
    ? buildMultimodalMessages(baseChatMessages, imageAtts)
    : baseChatMessages
  // 含图片时 content 是数组；为路由估算只取文本部分
  const taskInputForRoute = baseChatMessages.map((message) => message.content).join('\n')
  const expectedRoute = resolveModelRoute({
    scene: 'chat',
    modelHint,
    taskInput: taskInputForRoute
  })
  // 多模态时仅按文本部分估算 token，避免对 content 数组使用 join 产生噪声
  const estimatedInputTokens = estimateMessagesTokens(baseChatMessages)
  const startedAt = Date.now()

  await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estimatedInputTokens)

  try {
    const result = await routeChatResult(chatMessages, modelHint, 'chat')
    const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(result.text.length / 4))

    await commitUserAiQuotaUsage(app.prisma, userId, result.route.providerId, totalTokens)
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: result.route.providerId,
      model: result.route.model,
      messages: baseChatMessages,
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
    const reply = extractReplyFromAi(result.text, parsed)
    const summary = String(parsed?.summary || '').trim().slice(0, 500)

    // AI 还在反问，不输出 nodes
    if (!isReady) {
      return {
        ready: false,
        reply: reply || '我还需要再多了解一下你的情况，能告诉我你目前的基础，以及平时主要用碎片化时间还是大块完整时间来学习吗？',
        summary: '',
        title: '',
        description: '',
        nodes: [],
        options: extractOptions(parsed)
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
      nodes: nodes.slice(0, 15),
      options: extractOptions(parsed)
    }
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: expectedRoute.providerId,
      model: expectedRoute.model,
      messages: baseChatMessages,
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
      content: '你是 Kapibala 学习支线规划器。请围绕给定主线节点生成 1 个中文支线节点。只输出 JSON，不要输出解释文字。JSON 格式必须为 {"branches":[{"title":"...","description":"...","kind":"branch|practice|reading","level":2}]}。标题简洁，描述必须可执行。'
    },
    {
      role: 'user' as const,
      content: `当前学习路线：${trackTitle}\n当前主线节点：${nodeTitle}\n额外需求：${prompt || '无'}\n请生成适合插入当前节点下的学习支线。`
    }
  ]
  const startedAt = Date.now()

  // 整段 AI 流程都用 try/catch 兜住，任何失败（路由解析 / 配额 / 网络 / 解析）都回退到本地 fallback，
  // 保证「生成支线」这一用户动作不会因为 AI 不可用而整体失败。
  try {
    const expectedRoute = resolveModelRoute({
      scene: 'chat',
      taskInput: messages.map((message) => message.content).join('\n')
    })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estimatedInputTokens)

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

    return branches.length ? branches.slice(0, 1) : fallback
  } catch (error) {
    await recordAiUsageLog({
      prisma: app.prisma,
      userId,
      provider: 'unknown',
      model: 'unknown',
      messages,
      scene: 'chat',
      source: 'learn.branch.generate',
      latencyMs: Date.now() - startedAt,
      status: 'error',
      errorMessage: (error as Error).message,
      metadata: { nodeTitle }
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
    originalPrompt: track.originalPrompt ?? null,
    progress: nodes.length ? doneCount / nodes.length : 0,
    nodes
  }
}

// 把一段 Buffer 按 mimeType / 文件名扩展名解析成纯文本
async function extractTextFromBuffer(buffer: Buffer, mimeType: string, filename: string): Promise<string> {
  const ext = (filename.match(/\.([a-zA-Z0-9]+)$/)?.[1] || '').toLowerCase()
  const mt = (mimeType || '').toLowerCase()

  // 纯文本类（包括代码、md、json、csv 等）
  const isPlainText = (
    mt.startsWith('text/') ||
    mt === 'application/json' ||
    mt === 'application/xml' ||
    mt === 'application/x-yaml' ||
    [
      'txt', 'md', 'markdown', 'rst', 'json', 'yaml', 'yml', 'xml', 'csv', 'tsv',
      'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'py', 'rb', 'go', 'rs', 'java',
      'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'kt', 'swift', 'php', 'sh', 'bash', 'zsh',
      'sql', 'css', 'scss', 'less', 'html', 'htm', 'log', 'ini', 'toml', 'conf', 'env'
    ].includes(ext)
  )
  if (isPlainText) {
    return buffer.toString('utf-8')
  }

  // PDF
  if (mt === 'application/pdf' || ext === 'pdf') {
    try {
      const mod: any = await import('pdf-parse')
      const pdfParse = mod.default || mod
      const data = await pdfParse(buffer)
      return String(data?.text || '').trim()
    } catch (err: any) {
      throw new Error(`PDF 解析失败：${err?.message || '依赖未安装，请在 backend 运行 pnpm install'}`)
    }
  }

  // DOCX
  if (
    mt === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    try {
      const mod: any = await import('mammoth')
      const mammoth = mod.default || mod
      const result = await mammoth.extractRawText({ buffer })
      return String(result?.value || '').trim()
    } catch (err: any) {
      throw new Error(`DOCX 解析失败：${err?.message || '依赖未安装，请在 backend 运行 pnpm install'}`)
    }
  }

  // 老式 DOC：mammoth 不支持，建议用户另存为 docx
  if (mt === 'application/msword' || ext === 'doc') {
    throw new Error('暂不支持旧版 .doc 格式，请在 Word 中另存为 .docx 后再上传')
  }

  // 其它类型尝试当文本读
  if (buffer.length < 200_000) {
    const fallback = buffer.toString('utf-8')
    // 简单启发：可打印字符占比 > 80% 才认为是文本
    let printable = 0
    for (let i = 0; i < fallback.length; i++) {
      const c = fallback.charCodeAt(i)
      if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 0x4e00) printable++
    }
    if (printable / Math.max(1, fallback.length) > 0.8) return fallback
  }
  throw new Error(`暂不支持的文件类型：${mimeType || ext || 'unknown'}`)
}

// 验证节点归属：返回带 track 的节点，确认 track.userId === 当前用户；否则抛 404
async function loadOwnedNode(app: FastifyInstance, nodeId: string, userId: string) {
  const node = await app.prisma.learnNode.findUnique({
    where: { id: nodeId },
    include: { track: true }
  })
  if (!node || !node.track || node.track.userId !== userId) {
    throw app.httpErrors.notFound('学习节点不存在或无权访问')
  }
  return node
}

// ── 节点学习内容（v2） prompt builders：两阶段生成 + Markdown 渲染 + Mermaid 辅助图 ──
//
// Stage 1: 大纲（subtitle / overview / sectionPlans / deepDiveQuestions / widgetType）
// Stage 2: 每个小节单独生成（heading / content[Markdown] / keyPoints）
// Stage 3: 收尾（summary / commonMistakes / nextSteps）
// 取消了原来的 practiceExercises 字段；content 中按需嵌入 ```mermaid``` 代码块作为辅助理解图。

// 从对话总结里推断用户的时间形态，用来调节单个节点内容的长短。
// propose 阶段会把结论以「时间形态：碎片化/大块时间/混合」写进 summary。
type LearningPace = 'fragmented' | 'block' | 'default'
function inferLearningPace(conversationSummary: string): LearningPace {
  const s = conversationSummary || ''
  if (/时间形态：?\s*碎片/.test(s)) return 'fragmented'
  if (/时间形态：?\s*大块/.test(s)) return 'block'
  // 兜底：没有固定措辞时按关键词猜
  if (/碎片化|零散|通勤|课间|挤时间/.test(s)) return 'fragmented'
  if (/大块|整块|集中|一次.{0,4}(小时|h)|专注.{0,4}小时/.test(s)) return 'block'
  return 'default'
}

function buildOutlinePrompt(isMainNode: boolean, pace: LearningPace = 'default'): string {
  let lengthHint: string
  if (!isMainNode) {
    // 支线节点固定轻量，不随主线时间形态变化
    lengthHint = '支线节点：sectionPlans 需要 2-3 项，整篇阅读时长约 10-15 分钟'
  } else if (pace === 'fragmented') {
    lengthHint = '主线节点（用户时间碎片化，单次要能学完，篇幅克制）：sectionPlans 需要 3-4 项，整篇阅读时长 15-30 分钟'
  } else if (pace === 'block') {
    lengthHint = '主线节点（用户有大块时间，可充分展开深入）：sectionPlans 需要 5-7 项，整篇阅读时长 30 分钟以上'
  } else {
    lengthHint = '主线节点：sectionPlans 需要 4-6 项，整篇阅读时长 10-30 分钟'
  }
  return [
    '你是 Kapibala 高质量学习内容生成器。本轮只生成"节点大纲"，不要生成正文。',
    '',
    `任务：${lengthHint}。`,
    '',
    '输出 JSON 结构（只输出 JSON，不要任何额外说明文字）：',
    '{',
    '  "subtitle": "本节核心问题一句话概括（20-60字）",',
    '  "overview": "本节导读（80-200字）。可以使用 Markdown 语法。",',
    '  "sectionPlans": [',
    '    {',
    '      "heading": "小节标题",',
    '      "brief": "本小节计划讲的核心点（一句话，20-60字）",',
    '      "keyPointsHint": "本小节计划覆盖的关键术语或要点提示，逗号分隔"',
    '    }',
    '  ],',
    '  "deepDiveQuestions": ["引导深入思考的问题 3-5 个，每个 20-60 字"],',
    '  "widgetType": "simulation | diagram | code | mindmap | none",',
    '  "widgetOutline": {',
    '    "concept": "该交互组件要演示的核心概念",',
    '    "keyVariables": ["simulation 类型时：可调节的关键变量名"],',
    '    "diagramType": "diagram 类型时：flowchart | mindmap | hierarchy | system",',
    '    "language": "code 类型时：python | javascript"',
    '  }',
    '}',
    '',
    '规则：',
    '- sectionPlans 之间要有递进逻辑：从概念建立到机制拆解再到关键应用，避免重复',
    '- widgetType 选择：',
    '  - simulation：物理/化学/数学/算法动画类主题',
    '  - diagram：流程、架构、关系图类主题',
    '  - mindmap：知识脉络梳理、概念分类型主题',
    '  - code：编程、算法、数据处理类主题',
    '  - none：纯理论、历史、文学等不适合交互的主题',
    '- widgetOutline 只需提供与所选 widgetType 相关的字段，其他可省略',
    '- overview 可以使用 Markdown（粗体、列表、行内代码、$公式$），但不要写"本节将……"这类空洞导读'
  ].join('\n')
}

function buildSectionPrompt(isMainNode: boolean, outline: any): string {
  const contentLength = isMainNode
    ? '正文不少于 400 字，可达 600 字'
    : '正文不少于 200 字，可达 400 字'
  const planList = Array.isArray(outline?.sectionPlans)
    ? outline.sectionPlans.map((p: any, idx: number) => `${idx + 1}. ${p?.heading || ''}（${p?.brief || ''}）`).join('；')
    : ''
  return [
    '你是 Kapibala 高质量学习内容生成器。本轮为指定的一个学习小节生成"详细正文"。',
    '',
    '**直接输出该小节的 GFM Markdown 正文**，不要 JSON 包裹、不要 heading、不要 keyPoints 列表、不要任何元数据头。',
    '不要在开头写 "## 标题" —— 前端会自动渲染标题。',
    '',
    `字数要求：${contentLength}。`,
    '',
    'Markdown 语法约束（请严格遵守）：',
    '- 段落用空行分隔；要点列表用 `- `；编号列表用 `1. `；引用用 `> `；强调用 `**粗体**` 或 `*斜体*`',
    '- 行内代码用反引号；代码块用三反引号 + 语言名，例如：',
    '  ```python',
    '  def add(a, b):',
    '      return a + b',
    '  ```',
    '- 数学公式：行内用 $E=mc^2$，块级用 $$ ... $$',
    '- 表格用 GFM 表格语法',
    '- **辅助理解图**（重要）：当本小节有"不出图就讲不清"的关键概念（流程、结构、关系、时序）时，',
    '  插入一段 ```mermaid 代码块，使用 flowchart / sequenceDiagram / classDiagram / mindmap 等语法。',
    '  规则：节点数 ≤ 12；中文标签且 ≤ 8 字；不需要图时不要硬塞；整篇正文最多 1 个 mermaid 图。',
    '',
    '教学规则：',
    '- 内容要有实质性教学价值：具体例子、原理解释、关键术语定义、与已学内容衔接',
    '- 主动使用比喻、生活类比、对比说明三种讲解手法',
    '- 根据用户背景调整深度：初学者多用类比与例子；进阶者直接讲原理与边界情况',
    '- 编程类主题至少包含一段可运行、有注释的代码示例（不要伪代码）',
    '- 禁止空洞套话，禁止"本节将介绍……"、"通过本节你将学到……"这类导读重复',
    '- **不要**输出"练习"、"练一练"、"动手实践"等条目（练习已从本系统移除）',
    '',
    '上下文（仅用于本小节定位，无需与其他小节衔接，并行生成中）：',
    `节点子标题：${outline?.subtitle || ''}`,
    `所有小节计划：${planList}`
  ].join('\n')
}

function buildFinalPrompt(isMainNode: boolean): string {
  return [
    '你是 Kapibala 高质量学习内容生成器。本轮基于已生成的小节，生成本节点的"收尾内容"。',
    '',
    '输出 JSON 结构（只输出 JSON，不要任何额外说明文字）：',
    '{',
    `  "summary": "本节总结，串联所有小节核心要点（${isMainNode ? '150-300字' : '80-150字'}）。可以使用 Markdown。",`,
    '  "commonMistakes": ["学习过程中常见的误区 3-5 条，每条 30-80 字"],',
    '  "nextSteps": ["学完本节后建议的下一步 2-4 条，每条 20-50 字"]',
    '}',
    '',
    '规则：',
    '- summary 需要真正"串联"，不要把每节标题罗列一遍',
    '- summary 可以使用 Markdown（粗体、列表、行内代码、行内数学公式 $...$）',
    '- commonMistakes 要写"实战中真的会踩的坑"，不要写"要认真学习"这种空话',
    '- nextSteps 要可执行，例如"读 XXX 章节"、"动手做 YYY 实验"，不要空泛',
    '- **不要**生成 practiceExercises 字段（练习已从本系统移除）'
  ].join('\n')
}

export function registerLearnRoutes(app: FastifyInstance) {
  // ── 附件文本抽取：用户在规划对话里上传 PDF/DOC/TXT/代码，前端先调这个拿到文本 ──
  app.post('/learn/attachments/extract', { preHandler: app.authenticate }, async (req, reply) => {
    const data = await (req as any).file?.()
    if (!data) {
      return reply.code(400).send({ error: '缺少文件' })
    }
    const filename = String(data.filename || 'attachment')
    const mimeType = String(data.mimetype || 'application/octet-stream')
    const chunks: Buffer[] = []
    let total = 0
    const MAX = 12 * 1024 * 1024 // 12MB
    try {
      for await (const chunk of data.file) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        total += buf.length
        if (total > MAX) {
          return reply.code(413).send({ error: '文件超过 12MB 上限' })
        }
        chunks.push(buf)
      }
      const buffer = Buffer.concat(chunks)
      const text = await extractTextFromBuffer(buffer, mimeType, filename)
      // 限制注入到 AI 的文本长度（约 60k 字符）
      const truncated = text.length > 60_000
      const limited = truncated ? text.slice(0, 60_000) : text
      return { filename, mimeType, text: limited, originalLength: text.length, truncated }
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message || '附件解析失败' })
    }
  })

  app.get('/learn/tracks', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const tracks = await app.prisma.learnTrack.findMany({
      where: { userId },
      orderBy: { orderIndex: 'asc' },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })

    const progressRows = await app.prisma.learnProgress.findMany({ where: { userId } })
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )

    return tracks.map((track: (typeof tracks)[number]) => mapTrackWithProgress(track, progressMap))
  })

  app.get('/learn/tracks/:id', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const id = (req.params as { id: string }).id
    const track = await app.prisma.learnTrack.findUnique({
      where: { id },
      include: { nodes: { orderBy: { orderIndex: 'asc' } } }
    })
    if (!track) throw app.httpErrors.notFound()
    if (track.userId !== userId) throw app.httpErrors.notFound()

    const progressRows = await app.prisma.learnProgress.findMany({
      where: {
        userId,
        nodeId: { in: track.nodes.map((node: (typeof track.nodes)[number]) => node.id) }
      }
    })
    const progressMap = new Map<string, (typeof progressRows)[number]>(
      progressRows.map((progress: (typeof progressRows)[number]) => [progress.nodeId, progress])
    )

    return mapTrackWithProgress(track, progressMap)
  })

  app.delete('/learn/tracks/:id', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.user!.sub
    const id = (req.params as { id: string }).id
    const track = await app.prisma.learnTrack.findUnique({ where: { id }, select: { userId: true } })
    if (!track || track.userId !== userId) return reply.code(404).send({ error: '学习路线不存在或无权访问' })
    // 节点、Quiz、Attempt、Progress 都通过外键 onDelete: Cascade 自动清理
    await app.prisma.learnTrack.delete({ where: { id } })
    return { ok: true }
  })

  // 批量删除：传一组用户拥有的 trackId，只会删命中条件的，未命中的静默跳过
  app.post('/learn/tracks/batch-delete', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const body = z.object({ ids: z.array(z.string().min(1)).min(1).max(50) }).parse(req.body)
    const result = await app.prisma.learnTrack.deleteMany({
      where: { id: { in: body.ids }, userId }
    })
    return { ok: true, deleted: result.count }
  })

  // 拖拽重排：客户端给出全部本人 track 的 id 顺序，服务端按顺序覆盖 orderIndex
  app.patch('/learn/tracks/reorder', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const body = z.object({ order: z.array(z.string().min(1)).min(1).max(200) }).parse(req.body)
    // 只接受用户自己的 track
    const owned = await app.prisma.learnTrack.findMany({
      where: { userId, id: { in: body.order } },
      select: { id: true }
    })
    const ownedSet = new Set(owned.map((t) => t.id))
    // 按客户端顺序写 orderIndex（跳过不属于本人的 id）
    let nextIndex = 1
    const ops: Promise<unknown>[] = []
    for (const id of body.order) {
      if (!ownedSet.has(id)) continue
      ops.push(app.prisma.learnTrack.update({
        where: { id },
        data: { orderIndex: nextIndex }
      }))
      nextIndex += 1
    }
    await Promise.all(ops)
    return { ok: true, count: ops.length }
  })

  app.post('/learn/tracks/generate', { preHandler: app.authenticate }, async (req) => {
    const body = generateTrackBody.parse(req.body)
    const userId = req.user!.sub
    const plan = await buildTrackPlan(app, userId, body.prompt)
    const maxOrder = await app.prisma.learnTrack.aggregate({
      where: { userId },
      _max: { orderIndex: true }
    })

    const track = await app.prisma.learnTrack.create({
      data: {
        userId,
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
    const proposal = await buildProposedTrack(app, req.user!.sub, messages, body.lockedNodes, body.attachments)

    return {
      originalPrompt,
      ready: proposal.ready,
      reply: proposal.reply,
      summary: proposal.summary,
      options: proposal.options || [],
      plan: proposal.ready ? {
        title: proposal.title,
        description: proposal.description,
        nodes: proposal.nodes
      } : null
    }
  })

  app.post('/learn/tracks/confirm', { preHandler: app.authenticate }, async (req) => {
    const body = confirmTrackBody.parse(req.body)
    const userId = req.user!.sub
    const maxOrder = await app.prisma.learnTrack.aggregate({
      where: { userId },
      _max: { orderIndex: true }
    })

    const track = await app.prisma.learnTrack.create({
      data: {
        userId,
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

  app.get('/learn/nodes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const node = await loadOwnedNode(app, id, req.user!.sub)
    return node
  })

  app.post('/learn/nodes/:id/branches', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = generateBranchBody.parse(req.body)
    const node = await loadOwnedNode(app, id, req.user!.sub)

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

  // ── 测验 Quiz：用户主动触发，不自动生成 ──
  // 题目结构（DB 里 LearnNodeQuiz.questions JSON）：
  //   short：{ id, type:'short', prompt, referenceAnswer, scoringHints, explanation? }
  //   code： { id, type:'code',  prompt, language:'python'|'javascript', starterCode, testCases:[{input,expectedOutput,description?,hidden?}], referenceSolution, explanation? }
  app.get('/learn/nodes/:id/quiz', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    await loadOwnedNode(app, id, req.user!.sub)
    const quiz = await app.prisma.learnNodeQuiz.findUnique({ where: { nodeId: id } })
    if (!quiz) return reply.code(404).send({ error: '该节点尚未生成测验' })
    // 不把 referenceAnswer / scoringHints / referenceSolution / 隐藏测试用例直接吐给客户端
    const sanitized = (Array.isArray(quiz.questions) ? quiz.questions : []).map((q: any) => {
      if (q.type === 'code') {
        // 隐藏测试也下发给前端（前端执行），UI 自己决定如何展示——只显示 pass/fail，不显示 input/expected
        const testCases = (Array.isArray(q.testCases) ? q.testCases : []).map((tc: any) => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          description: tc.description,
          hidden: !!tc.hidden
        }))
        return {
          id: q.id,
          type: 'code',
          prompt: q.prompt,
          language: q.language || 'python',
          starterCode: q.starterCode || '',
          testCases
        }
      }
      // 老数据可能仍是 single/multi —— 一律降级为 short，避免前端报错
      return {
        id: q.id,
        type: 'short',
        prompt: q.prompt
      }
    })
    return {
      quizId: quiz.id,
      passScore: quiz.passScore,
      generatedAt: quiz.createdAt,
      questions: sanitized
    }
  })

  app.post('/learn/nodes/:id/quiz/generate', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const node = await loadOwnedNode(app, id, req.user!.sub)

    const trackContext = `当前学习路线：${node.track.title}\n${node.track.description || ''}`
    const nodeContext = `节点：${node.title}\n${node.description || ''}`
    const conversationSummary = node.track.conversationSummary || ''

    const messages = [
      {
        role: 'system' as const,
        content:
          '你是 Kapibala 测验出题助手。请围绕给定学习节点生成 5-7 道全简答制中文测验题，覆盖该节点的核心概念与常见易错点。\n' +
          '\n' +
          '题型只有两种（**严禁**生成 single/multi 选择题）：\n' +
          '- short 简答题：用户用 30-200 字作答，必须提供 referenceAnswer 与 scoringHints\n' +
          '- code 代码题：用户在浏览器内编写代码（仅支持 python 或 javascript），必须提供 language / starterCode / testCases / referenceSolution\n' +
          '\n' +
          '题型配比建议：\n' +
          '- 若节点主题适合编程/算法/数据处理：4-5 道 short + 1-2 道 code\n' +
          '- 若节点主题是纯理论/历史/概念，不适合编程：全部 short 题，0 道 code\n' +
          '- 不允许 code 题超过 2 道\n' +
          '\n' +
          '只输出 JSON，不要任何额外说明。结构为：\n' +
          '{"questions":[\n' +
          '  {"id":"q1","type":"short","prompt":"题干","referenceAnswer":"参考答案（150字以内）","scoringHints":"评分时重点看是否提到 X、Y、Z","explanation":"解析（可选）"},\n' +
          '  {"id":"q2","type":"code","prompt":"用 Python 实现一个函数 solve(n)，返回 1..n 的乘积。","language":"python","starterCode":"def solve(n: int) -> int:\\n    # TODO\\n    return 0\\n","testCases":[{"input":"solve(5)","expectedOutput":"120","description":"基础场景","hidden":false},{"input":"solve(0)","expectedOutput":"1","hidden":true},{"input":"solve(1)","expectedOutput":"1","hidden":true}],"referenceSolution":"def solve(n):\\n    r = 1\\n    for i in range(1, n+1):\\n        r *= i\\n    return r\\n","explanation":"考察阶乘的边界处理"}\n' +
          ']}\n' +
          '\n' +
          'short 题规则：\n' +
          '- prompt 不少于 20 字，包含具体情境，避免空泛\n' +
          '- referenceAnswer 是标准答案（≤150 字），用于对照\n' +
          '- scoringHints 是评分要点（≤120 字），列出必须命中的关键概念\n' +
          '\n' +
          'code 题规则（**严格遵守**）：\n' +
          '- language 只能是 "python" 或 "javascript"，不允许其它值\n' +
          '- starterCode 必须给出函数签名 + // TODO 或 # TODO 注释，**不要泄露答案**\n' +
          '- testCases 数量 3-5；至少 1 个 hidden=true 的隐藏用例（防止用户硬编码）\n' +
          '- testCases[i].input 是一段可直接执行的"调用表达式"：\n' +
          '    python 例：`print(solve(5))` 或 `solve(5)` （前端会用 print 包裹后比较）\n' +
          '    javascript 例：`console.log(solve(5))` 或 `solve(5)` （前端会把表达式结果转成字符串比较）\n' +
          '- expectedOutput 是期望输出的字符串（前端按 trim 后做严格相等比较）\n' +
          '- referenceSolution 是完整解答，必须能跑通所有 testCases\n' +
          '- 不要使用任何第三方库依赖（python 只能用标准库；javascript 只能用 ES2020 标准内置）\n' +
          '- 不要包含 I/O 交互（input()、readline()）\n' +
          '- 不要包含网络/文件 I/O（open、fetch、requests）\n' +
          '\n' +
          '通用规则：\n' +
          '- id 用 q1/q2/q3... 顺序编号\n' +
          '- prompt 包含具体情境，避免空泛\n' +
          '- explanation 50-150 字（可选）'
      },
      {
        role: 'user' as const,
        content: [
          trackContext,
          nodeContext,
          conversationSummary ? `用户学习背景：${conversationSummary}` : '',
          '请生成测验题。'
        ].filter(Boolean).join('\n\n')
      }
    ]

    const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: messages.map((m) => m.content).join('\n') })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()

    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user!.sub, expectedRoute.providerId, estimatedInputTokens)
      const { route, text } = await routeChatResult(messages, undefined, 'chat')
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(text.length / 4))
      await commitUserAiQuotaUsage(app.prisma, req.user!.sub, route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: route.providerId,
        model: route.model,
        messages,
        responseText: text,
        scene: 'chat',
        source: 'learn.node.quiz.generate',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity }
      }).catch(() => undefined)

      const parsed = parseJsonBlock<{ questions: any[] }>(text)
      const rawQuestions = Array.isArray(parsed?.questions) ? parsed!.questions : []
      const normalized = rawQuestions
        .map((q, idx) => {
          // 强制只接受 short / code 两种；其它类型（单选/多选等）一律转为 short
          const rawType = String(q?.type || '').toLowerCase()
          const type = (rawType === 'code') ? 'code' : 'short'
          const base: any = {
            id: String(q?.id || `q${idx + 1}`),
            type,
            prompt: String(q?.prompt || '').trim().slice(0, 800),
            explanation: q?.explanation ? String(q.explanation).trim().slice(0, 600) : undefined
          }
          if (type === 'short') {
            base.referenceAnswer = String(q?.referenceAnswer || '').trim().slice(0, 600)
            base.scoringHints = String(q?.scoringHints || '').trim().slice(0, 400)
          } else {
            const language = (q?.language === 'python' || q?.language === 'javascript') ? q.language : 'python'
            const starterCode = String(q?.starterCode || '').slice(0, 4000)
            const referenceSolution = String(q?.referenceSolution || '').slice(0, 8000)
            const testCases = Array.isArray(q?.testCases)
              ? q.testCases.map((tc: any) => ({
                  input: String(tc?.input || '').slice(0, 1000),
                  expectedOutput: String(tc?.expectedOutput || '').slice(0, 4000),
                  description: tc?.description ? String(tc.description).trim().slice(0, 200) : undefined,
                  hidden: !!tc?.hidden
                })).filter((tc: any) => tc.input && (tc.expectedOutput !== ''))
              : []
            base.language = language
            base.starterCode = starterCode
            base.referenceSolution = referenceSolution
            base.testCases = testCases
          }
          return base
        })
        .filter((q) => q.prompt && (
          (q.type === 'short') ||
          (q.type === 'code' && q.starterCode && q.testCases?.length >= 1)
        ))

      if (!normalized.length) {
        return reply.code(502).send({ error: '生成的题目格式不合规，请稍后重试' })
      }

      const upserted = await app.prisma.learnNodeQuiz.upsert({
        where: { nodeId: id },
        create: {
          nodeId: id,
          questions: normalized,
          passScore: 70,
          generatedBy: 'ai',
          model: route.model
        },
        update: {
          questions: normalized,
          generatedBy: 'ai',
          model: route.model
        }
      })

      // 返回不含 referenceAnswer / referenceSolution / scoringHints 的客户端版
      const sanitized = normalized.map((q) => {
        if (q.type === 'short') {
          return { id: q.id, type: 'short', prompt: q.prompt }
        }
        const testCases = (q.testCases || []).map((tc: any) => ({
          input: tc.input, expectedOutput: tc.expectedOutput, description: tc.description, hidden: !!tc.hidden
        }))
        return {
          id: q.id,
          type: 'code',
          prompt: q.prompt,
          language: q.language,
          starterCode: q.starterCode,
          testCases
        }
      })
      return {
        quizId: upserted.id,
        passScore: upserted.passScore,
        generatedAt: upserted.createdAt,
        questions: sanitized
      }
    } catch (error: any) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages,
        scene: 'chat',
        source: 'learn.node.quiz.generate',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: error?.message || 'unknown',
        metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason }
      }).catch(() => undefined)
      return reply.code(500).send({ error: error?.message || '测验生成失败' })
    }
  })

  app.post('/learn/nodes/:id/quiz/attempt', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = z.object({
      answers: z.array(z.object({
        questionId: z.string(),
        // short 题：text 是用户作答文本
        text: z.string().max(4000).optional(),
        // code 题：code 是用户提交的代码；testResults 是前端运行得到的每个用例 pass/fail
        code: z.string().max(20000).optional(),
        testResults: z.array(z.object({
          index: z.number().int().min(0).max(50),
          passed: z.boolean(),
          actualOutput: z.string().max(8000).optional(),
          error: z.string().max(2000).optional(),
          hidden: z.boolean().optional()
        })).max(50).optional(),
        // 兼容字段：旧前端可能仍传 selectedIndexes，丢弃即可
        selectedIndexes: z.array(z.number().int().min(0).max(20)).max(20).optional()
      })).max(20),
      durationMs: z.number().int().min(0).max(36_00_000).optional()
    }).parse(req.body)
    await loadOwnedNode(app, id, req.user!.sub)

    const quiz = await app.prisma.learnNodeQuiz.findUnique({ where: { nodeId: id } })
    if (!quiz) return reply.code(404).send({ error: '该节点尚未生成测验' })
    const questions = Array.isArray(quiz.questions) ? (quiz.questions as any[]) : []
    if (!questions.length) return reply.code(400).send({ error: '题目数据异常' })

    type ScoreItem = {
      questionId: string
      type: string
      correct: boolean
      partial?: number
      userAnswer: any
      explanation?: string
      referenceAnswer?: string
      testReport?: { total: number; passed: number; failed: number; hiddenPassed: number; hiddenTotal: number }
    }
    const breakdown: ScoreItem[] = []
    let totalWeight = 0
    let weightedCorrect = 0

    const answerMap = new Map<string, typeof body.answers[number]>(body.answers.map((a) => [a.questionId, a]))

    // 准备简答题需要 AI 评分的列表（一次调用搞定，避免每题一次请求）
    const shortItems: Array<{ q: any; userText: string }> = []
    // code 题用客户端 testResults 算分，但额外请 AI 给一段定性点评
    const codeItems: Array<{ q: any; userCode: string; report: ScoreItem['testReport']; score: number }> = []
    for (const q of questions) {
      totalWeight += 1
      const userAns = answerMap.get(q.id)
      if (q.type === 'short') {
        shortItems.push({ q, userText: String(userAns?.text || '').trim() })
      } else if (q.type === 'code') {
        // 用 server 端 testCases 数量作为分母，客户端 testResults 的 passed 作为分子（不信任 hidden 字段，重新对齐）
        const serverCases: any[] = Array.isArray(q.testCases) ? q.testCases : []
        const total = serverCases.length || 0
        const results = Array.isArray(userAns?.testResults) ? userAns!.testResults! : []
        const indexed = new Map(results.map((r) => [r.index, r]))
        let passed = 0
        let hiddenPassed = 0
        let hiddenTotal = 0
        for (let i = 0; i < total; i++) {
          const r = indexed.get(i)
          const isHidden = !!serverCases[i].hidden
          if (isHidden) hiddenTotal += 1
          if (r?.passed) {
            passed += 1
            if (isHidden) hiddenPassed += 1
          }
        }
        const codeScore = total > 0 ? (passed / total) : 0
        weightedCorrect += codeScore
        codeItems.push({
          q,
          userCode: String(userAns?.code || ''),
          report: { total, passed, failed: total - passed, hiddenPassed, hiddenTotal },
          score: codeScore
        })
      } else {
        // 兜底（理论不该出现）：旧选择题数据 → 按 0 分计
        breakdown.push({
          questionId: q.id,
          type: q.type,
          correct: false,
          partial: 0,
          userAnswer: null,
          explanation: '题型已废弃，按 0 分计'
        })
      }
    }

    // 用 AI 一次性评分所有简答题
    if (shortItems.length) {
      const judgeMessages = [
        {
          role: 'system' as const,
          content:
            '你是测验评分助手。我会给你若干道简答题、参考答案、评分要点，以及用户的回答。请按 0-1 分给出每题的得分（0=完全错 / 0.3=有部分要点 / 0.7=大部分要点 / 1.0=完整命中或等价表述）。\n' +
            '只输出 JSON：{"items":[{"id":"q3","score":0.7,"feedback":"针对该题的简短中文点评（30-80字）"}]}'
        },
        {
          role: 'user' as const,
          content: shortItems.map(({ q, userText }) =>
            `[${q.id}]\n题干：${q.prompt}\n参考答案：${q.referenceAnswer || ''}\n评分要点：${q.scoringHints || ''}\n用户回答：${userText || '(空)'}`
          ).join('\n\n---\n\n')
        }
      ]
      try {
        const { text: judgeText } = await routeChatResult(judgeMessages, undefined, 'chat')
        const parsedJudge = parseJsonBlock<{ items: Array<{ id: string; score: number; feedback: string }> }>(judgeText)
        const judgeMap = new Map<string, { score: number; feedback: string }>()
        for (const it of (parsedJudge?.items || [])) {
          judgeMap.set(String(it.id), {
            score: Math.max(0, Math.min(1, Number(it.score) || 0)),
            feedback: String(it.feedback || '').slice(0, 240)
          })
        }
        for (const { q, userText } of shortItems) {
          const judged = judgeMap.get(q.id) || { score: 0, feedback: 'AI 评分缺失，本题按 0 分计' }
          weightedCorrect += judged.score
          breakdown.push({
            questionId: q.id,
            type: 'short',
            correct: judged.score >= 0.7,
            partial: judged.score,
            userAnswer: userText,
            explanation: judged.feedback,
            referenceAnswer: q.referenceAnswer
          })
        }
      } catch {
        // AI 评分失败：简答题先按 0 分
        for (const { q, userText } of shortItems) {
          breakdown.push({
            questionId: q.id,
            type: 'short',
            correct: false,
            partial: 0,
            userAnswer: userText,
            explanation: 'AI 评分服务暂时不可用，本题按 0 分计',
            referenceAnswer: q.referenceAnswer
          })
        }
      }
    }

    // 代码题：分数已由前端 testResults 决定；这里加一段 AI 定性点评（不影响分数）
    if (codeItems.length) {
      const commentMessages = [
        {
          role: 'system' as const,
          content:
            '你是代码评审助手。我会给你若干道编程题、参考解答、用户代码、以及该用户代码在测试用例上的通过情况。请只对用户代码本身做定性评价（80-150 字中文），不要重新打分。\n' +
            '只输出 JSON：{"items":[{"id":"q2","feedback":"中文点评：可读性 / 边界处理 / 复杂度 / 改进建议"}]}'
        },
        {
          role: 'user' as const,
          content: codeItems.map(({ q, userCode, report }) =>
            `[${q.id}]\n题干：${q.prompt}\n语言：${q.language}\n参考解答：\n${q.referenceSolution || ''}\n\n用户代码：\n${userCode || '(空)'}\n\n测试通过：${report?.passed}/${report?.total}（含隐藏 ${report?.hiddenPassed}/${report?.hiddenTotal}）`
          ).join('\n\n---\n\n')
        }
      ]
      try {
        const { text: commentText } = await routeChatResult(commentMessages, undefined, 'chat')
        const parsedComment = parseJsonBlock<{ items: Array<{ id: string; feedback: string }> }>(commentText)
        const commentMap = new Map<string, string>()
        for (const it of (parsedComment?.items || [])) {
          commentMap.set(String(it.id), String(it.feedback || '').slice(0, 400))
        }
        for (const { q, userCode, report, score } of codeItems) {
          const feedback = commentMap.get(q.id) || ''
          breakdown.push({
            questionId: q.id,
            type: 'code',
            correct: report ? report.passed === report.total && report.total > 0 : false,
            partial: score,
            userAnswer: userCode,
            explanation: feedback,
            referenceAnswer: q.referenceSolution,
            testReport: report
          })
        }
      } catch {
        for (const { q, userCode, report, score } of codeItems) {
          breakdown.push({
            questionId: q.id,
            type: 'code',
            correct: report ? report.passed === report.total && report.total > 0 : false,
            partial: score,
            userAnswer: userCode,
            explanation: 'AI 点评服务暂时不可用，本题按测试用例通过情况计分',
            referenceAnswer: q.referenceSolution,
            testReport: report
          })
        }
      }
    }

    const score = totalWeight > 0 ? Math.round((weightedCorrect / totalWeight) * 100) : 0
    const passed = score >= (quiz.passScore || 70)

    await app.prisma.learnQuizAttempt.create({
      data: {
        userId: req.user!.sub,
        quizId: quiz.id,
        nodeId: id,
        answers: body.answers,
        score,
        passed,
        durationMs: body.durationMs ?? null
      }
    })

    return { score, passed, passScore: quiz.passScore, breakdown }
  })

  app.post('/learn/nodes/:id/complete', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const userId = req.user!.sub
    try {
      const node = await loadOwnedNode(app, id, userId)

      // 进度 upsert（原子，避免「先查再写」的竞态导致 P2002 唯一冲突）
      await app.prisma.learnProgress.upsert({
        where: { userId_nodeId: { userId, nodeId: id } },
        update: { done: true, doneAt: new Date() },
        create: { userId, nodeId: id, done: true, doneAt: new Date() }
      })

      // 积分累加：单独 try，失败不影响主流程（钱包/审计逻辑万一异常也不阻塞完成）
      try {
        await app.prisma.user.update({
          where: { id: userId },
          data: { points: { increment: 10 } }
        })
      } catch (pointsErr) {
        req.log.warn({ err: pointsErr, userId }, 'complete node: points increment failed (continue)')
      }

      const [total, done] = await Promise.all([
        app.prisma.learnNode.count({ where: { trackId: node.trackId } }),
        app.prisma.learnProgress.count({
          where: { userId, done: true, node: { trackId: node.trackId } }
        })
      ])

      return { progress: total ? done / total : 0 }
    } catch (err: any) {
      // 关键：把错误吞掉变成 5xx JSON，绝不让进程崩溃（502 通常意味着上游 TCP 断了）
      req.log.error({ err, userId, nodeId: id }, 'complete node failed')
      if (err?.statusCode) throw err // fastify httpErrors（如 404）按原状态码返回
      return reply.status(500).send({ message: `节点完成失败：${err?.message || '未知错误'}` })
    }
  })


  // ── 学习打卡热力图：返回最近 N 天每天完成的节点数 ──
  // 用 LearnProgress.doneAt 聚合（按用户本地日期，由前端传时区偏移）
  app.get('/learn/heatmap', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const query = (req.query as { days?: string; tzOffsetMin?: string; from?: string; to?: string }) || {}
    const tzOffsetMin = Number.isFinite(Number(query.tzOffsetMin)) ? Number(query.tzOffsetMin) : 0

    // 计算用户"今天"的本地日期键
    const today = new Date(Date.now() - tzOffsetMin * 60000)
    const todayKey = today.toISOString().slice(0, 10)

    // 优先用 from/to（YYYY-MM-DD），否则回退到 days 滚动窗口
    const dateKeyRe = /^\d{4}-\d{2}-\d{2}$/
    let items: Array<{ date: string; count: number }> = []
    let queryStartUtc: Date

    if (query.from && query.to && dateKeyRe.test(query.from) && dateKeyRe.test(query.to)) {
      // 解析为"用户本地日期 00:00"，转回 UTC 用于 doneAt 范围查询
      const fromLocalMs = Date.parse(`${query.from}T00:00:00Z`)
      const toLocalMs = Date.parse(`${query.to}T00:00:00Z`)
      if (!Number.isFinite(fromLocalMs) || !Number.isFinite(toLocalMs) || toLocalMs < fromLocalMs) {
        items = []
        queryStartUtc = new Date(0)
      } else {
        queryStartUtc = new Date(fromLocalMs + tzOffsetMin * 60000)
        const totalDays = Math.min(95, Math.round((toLocalMs - fromLocalMs) / 86400000) + 1)
        for (let i = 0; i < totalDays; i++) {
          const d = new Date(fromLocalMs + i * 86400000)
          items.push({ date: d.toISOString().slice(0, 10), count: 0 })
        }
      }
    } else {
      const days = Math.max(1, Math.min(120, Number(query.days) || 35))
      queryStartUtc = new Date(Date.now() - days * 86400000)
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(today.getTime() - i * 86400000)
        items.push({ date: d.toISOString().slice(0, 10), count: 0 })
      }
    }

    const rows = await app.prisma.learnProgress.findMany({
      where: { userId, done: true, doneAt: { gte: queryStartUtc } },
      select: { doneAt: true }
    })
    const countByDate = new Map<string, number>()
    for (const row of rows) {
      if (!row.doneAt) continue
      const local = new Date(row.doneAt.getTime() - tzOffsetMin * 60000)
      const key = local.toISOString().slice(0, 10)
      countByDate.set(key, (countByDate.get(key) || 0) + 1)
    }
    items = items.map((it) => ({ ...it, count: countByDate.get(it.date) || 0 }))

    // 连续打卡天数：始终基于截至今天的真实连续记录（不受 viewed 月影响）
    const streakRows = await app.prisma.learnProgress.findMany({
      where: { userId, done: true, doneAt: { gte: new Date(Date.now() - 95 * 86400000) } },
      select: { doneAt: true }
    })
    const streakSet = new Set<string>()
    for (const row of streakRows) {
      if (!row.doneAt) continue
      const local = new Date(row.doneAt.getTime() - tzOffsetMin * 60000)
      streakSet.add(local.toISOString().slice(0, 10))
    }
    let streak = 0
    for (let i = 0; i < 95; i++) {
      const d = new Date(today.getTime() - i * 86400000)
      if (streakSet.has(d.toISOString().slice(0, 10))) streak += 1
      else break
    }

    return { todayKey, items, streak }
  })


  // ── 节点内容 AI 生成（SSE 流式，携带对话摘要作为上下文）──
  app.post('/learn/nodes/:id/content', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = nodeContentBody.parse(req.body)
    const node = await loadOwnedNode(app, id, req.user!.sub)
    const userId = req.user!.sub

    // ── 命中 v2 缓存就直接吐出，不再调 AI；旧版（无 contentSchemaVersion）一律视为未生成 ──
    const cachedRaw = (node as any).cachedContent
    const isCachedV2 = cachedRaw && typeof cachedRaw === 'object' && (cachedRaw as any).contentSchemaVersion === 2
    if (!body.force && isCachedV2) {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      })
      reply.raw.write(`data: ${JSON.stringify({ stage: 'cached', content: cachedRaw })}\n\n`)
      reply.raw.write(`data: ${JSON.stringify({ done: true, cached: true })}\n\n`)
      reply.raw.end()
      return
    }

    const conversationSummary = body.conversationSummary || (node as any).track?.conversationSummary || ''
    const isMainNode = !node.parentId
    const pace = inferLearningPace(conversationSummary)
    const mainPaceDesc = pace === 'fragmented'
      ? '主线节点（时间碎片化，单次 15-30 分钟可学完，篇幅克制）'
      : pace === 'block'
        ? '主线节点（用户有大块时间，深度内容，30 分钟以上阅读量）'
        : '主线节点（深度内容，10-30分钟阅读量）'
    const baseContext = [
      `学习路线：${node.track.title}`,
      `当前节点：${node.title}`,
      `节点类型：${isMainNode ? mainPaceDesc : '支线节点（约10-15分钟阅读量）'}`,
      node.description ? `节点说明：${node.description}` : '',
      node.kind ? `节点风格：${node.kind}` : '',
      conversationSummary ? `用户学习背景（来自对话）：${conversationSummary}` : ''
    ].filter(Boolean).join('\n')

    const abortController = new AbortController()
    req.raw.on('close', () => abortController.abort())

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    // SSE 写互斥：并发 section 流式 delta 时，保证 frame 不会被截断交错
    let sendChain: Promise<void> = Promise.resolve()
    const send = (event: Record<string, unknown>) => {
      sendChain = sendChain.then(() => {
        try { reply.raw.write(`data: ${JSON.stringify(event)}\n\n`) } catch { /* ignore */ }
      })
    }

    // 非流式 AI 调用（用于 outline / final，需要解析 JSON）
    const callAi = async (sys: string, user: string, source: string) => {
      const messages = [
        { role: 'system' as const, content: sys },
        { role: 'user' as const, content: user }
      ]
      const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: user })
      const estIn = estimateMessagesTokens(messages)
      await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estIn)
      const startedAt = Date.now()
      try {
        const result = await routeChatResult(messages, undefined, 'chat')
        const totalTokens = estIn + Math.max(0, Math.ceil(result.text.length / 4))
        await commitUserAiQuotaUsage(app.prisma, userId, result.route.providerId, totalTokens)
        await recordAiUsageLog({
          prisma: app.prisma, userId,
          provider: result.route.providerId, model: result.route.model,
          messages, responseText: result.text, scene: 'chat', source,
          latencyMs: Date.now() - startedAt, status: 'success',
          metadata: { routeSource: result.route.source, routeReason: result.route.reason, complexity: result.route.complexity }
        }).catch(() => undefined)
        return result
      } catch (err) {
        await recordAiUsageLog({
          prisma: app.prisma, userId,
          provider: expectedRoute.providerId, model: expectedRoute.model,
          messages, scene: 'chat', source,
          latencyMs: Date.now() - startedAt, status: 'error',
          errorMessage: (err as Error).message,
          metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity }
        }).catch(() => undefined)
        throw err
      }
    }

    // 字符级流式 AI 调用（用于 section：每个 chunk 推送给前端打字机渲染）
    const callAiStreaming = async (sys: string, user: string, source: string, onDelta: (delta: string) => void) => {
      const messages = [
        { role: 'system' as const, content: sys },
        { role: 'user' as const, content: user }
      ]
      const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: user })
      const estIn = estimateMessagesTokens(messages)
      await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estIn)
      const startedAt = Date.now()
      try {
        const { route, iterator, getText } = routeChatStream(messages, undefined, 'chat', abortController.signal)
        for await (const chunk of iterator) {
          if (abortController.signal.aborted) break
          if (chunk.delta) onDelta(chunk.delta)
          if (chunk.done) break
        }
        const text = getText()
        const totalTokens = estIn + Math.max(0, Math.ceil(text.length / 4))
        await commitUserAiQuotaUsage(app.prisma, userId, route.providerId, totalTokens)
        await recordAiUsageLog({
          prisma: app.prisma, userId,
          provider: route.providerId, model: route.model,
          messages, responseText: text, scene: 'chat', source,
          latencyMs: Date.now() - startedAt, status: 'success',
          metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity }
        }).catch(() => undefined)
        return { text, route }
      } catch (err) {
        await recordAiUsageLog({
          prisma: app.prisma, userId,
          provider: expectedRoute.providerId, model: expectedRoute.model,
          messages, scene: 'chat', source,
          latencyMs: Date.now() - startedAt, status: 'error',
          errorMessage: (err as Error).message,
          metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity }
        }).catch(() => undefined)
        throw err
      }
    }

    try {
      // ── Stage 1：节点大纲（同步等待，下游 section 需要拿到 plans） ──
      const outlineRes = await callAi(buildOutlinePrompt(isMainNode, pace), baseContext, 'learn.node.content.outline')
      if (abortController.signal.aborted) return
      const outline = parseJsonBlock<any>(outlineRes.text)
      if (!outline || !Array.isArray(outline.sectionPlans) || outline.sectionPlans.length === 0) {
        throw new Error('节点大纲生成失败：未返回合法的 sectionPlans')
      }
      const maxSections = !isMainNode ? 3 : pace === 'block' ? 7 : pace === 'fragmented' ? 4 : 6
      outline.sectionPlans = outline.sectionPlans.slice(0, maxSections)
      send({ stage: 'outline', outline, route: outlineRes.route })

      // ── Stage 2：所有小节并发生成，字符级流式推送 ──
      // 每个 section 是纯 Markdown（不再 JSON 包裹），前端按 index 拼装即可
      const sectionPlans: any[] = outline.sectionPlans
      const sections: Array<{ heading: string; content: string; keyPoints: string[] }> = new Array(sectionPlans.length)
        .fill(null)
        .map(() => ({ heading: '', content: '', keyPoints: [] }))

      await Promise.all(sectionPlans.map(async (plan: any, i: number) => {
        const userPayload = [
          baseContext,
          '',
          `节点子标题：${outline.subtitle || ''}`,
          '',
          `请生成第 ${i + 1} 个小节（与其它小节并行生成中，无需考虑彼此衔接）：`,
          `  标题：${plan?.heading || ''}`,
          plan?.brief ? `  本节聚焦：${plan.brief}` : '',
          plan?.keyPointsHint ? `  关键要点提示：${plan.keyPointsHint}` : ''
        ].filter(Boolean).join('\n')

        let accumulated = ''
        try {
          const { text } = await callAiStreaming(
            buildSectionPrompt(isMainNode, outline),
            userPayload,
            'learn.node.content.section',
            (delta) => {
              accumulated += delta
              if (abortController.signal.aborted) return
              send({ stage: 'section-delta', index: i, delta })
            }
          )
          if (abortController.signal.aborted) return
          // 兜底：万一上面 onDelta 收到的字符串和 getText 累计的不一致，以 getText 为准
          const finalText = (text && text.length >= accumulated.length) ? text : accumulated
          sections[i] = {
            heading: String(plan?.heading || `小节 ${i + 1}`).slice(0, 80),
            content: finalText,
            // 现版 keyPoints 由 outline 的 keyPointsHint 切分而来（前端不强依赖）
            keyPoints: typeof plan?.keyPointsHint === 'string'
              ? plan.keyPointsHint.split(/[，,；;、]/).map((s: string) => s.trim()).filter((s: string) => s && s.length <= 60).slice(0, 5)
              : []
          }
          send({ stage: 'section', index: i, section: sections[i] })
        } catch (err) {
          send({ stage: 'section-error', index: i, error: String((err as Error)?.message || '小节生成失败') })
          throw err
        }
      }))

      if (abortController.signal.aborted) return

      // ── Stage 3：收尾内容（summary / commonMistakes / nextSteps） ──
      const finalUser = [
        baseContext,
        '',
        `节点子标题：${outline.subtitle || ''}`,
        '已生成小节摘要：',
        ...sections.map((s, idx) => `  ${idx + 1}. ${s.heading}`)
      ].join('\n')
      const finalRes = await callAi(buildFinalPrompt(isMainNode), finalUser, 'learn.node.content.final')
      const finalParsed = parseJsonBlock<any>(finalRes.text) || {}
      const finalBlock = {
        summary: String(finalParsed.summary || ''),
        commonMistakes: Array.isArray(finalParsed.commonMistakes)
          ? finalParsed.commonMistakes.map((s: any) => String(s).slice(0, 200)).slice(0, 6)
          : [],
        nextSteps: Array.isArray(finalParsed.nextSteps)
          ? finalParsed.nextSteps.map((s: any) => String(s).slice(0, 200)).slice(0, 5)
          : []
      }
      send({ stage: 'final', ...finalBlock })

      // ── 入库（v2 schema） ──
      const widgetType: string = ['simulation', 'diagram', 'code', 'mindmap', 'none'].includes(outline.widgetType)
        ? outline.widgetType
        : 'none'
      const fullDoc = {
        contentSchemaVersion: 2,
        subtitle: String(outline.subtitle || '').slice(0, 200),
        overview: String(outline.overview || ''),
        sections,
        summary: finalBlock.summary,
        commonMistakes: finalBlock.commonMistakes,
        nextSteps: finalBlock.nextSteps,
        deepDiveQuestions: Array.isArray(outline.deepDiveQuestions)
          ? outline.deepDiveQuestions.map((s: any) => String(s).slice(0, 200)).slice(0, 6)
          : [],
        deepDiveAnswers: {} as Record<string, string>,
        widgetType,
        widgetOutline: (outline.widgetOutline && typeof outline.widgetOutline === 'object') ? outline.widgetOutline : {}
      }
      await app.prisma.learnNode.update({
        where: { id },
        data: { cachedContent: fullDoc, cachedContentAt: new Date() }
      }).catch(() => undefined)
      send({ done: true })
    } catch (error) {
      send({ error: (error as Error).message })
    } finally {
      try { reply.raw.end() } catch { /* ignore */ }
    }
  })

  // ── DeepDive 问题答案生成（SSE，按 question index，按需 / 可缓存） ──
  app.post('/learn/nodes/:id/deepdive', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = deepDiveBody.parse(req.body)
    const node = await loadOwnedNode(app, id, req.user!.sub)
    const userId = req.user!.sub

    const cached = (node as any).cachedContent
    if (!cached || typeof cached !== 'object' || cached.contentSchemaVersion !== 2) {
      throw app.httpErrors.badRequest('请先生成节点内容（contentSchemaVersion=2）后再使用深入思考答案功能')
    }
    const questions: string[] = Array.isArray(cached.deepDiveQuestions) ? cached.deepDiveQuestions : []
    const question = questions[body.index]
    if (!question) {
      throw app.httpErrors.badRequest('问题索引超出范围或节点没有该深入思考问题')
    }
    const existingAnswers: Record<string, string> =
      (cached.deepDiveAnswers && typeof cached.deepDiveAnswers === 'object') ? cached.deepDiveAnswers : {}
    const cacheKey = String(body.index)

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    const send = (event: Record<string, unknown>) => reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)

    // 命中缓存
    if (!body.force && typeof existingAnswers[cacheKey] === 'string' && existingAnswers[cacheKey].length > 0) {
      send({ stage: 'cached', answer: existingAnswers[cacheKey], index: body.index })
      send({ done: true, cached: true })
      reply.raw.end()
      return
    }

    const abortController = new AbortController()
    req.raw.on('close', () => abortController.abort())

    // 拼装上下文：节点标题 + 子标题 + 已生成内容摘要
    const sectionDigest = Array.isArray(cached.sections)
      ? cached.sections.map((s: any, idx: number) => `${idx + 1}. ${String(s?.heading || '')} — ${(s?.keyPoints || []).join('；').slice(0, 120)}`).join('\n')
      : ''
    const systemPrompt = [
      '你是 Kapibala 高质量学习助手。请针对学习节点的一个「深入思考问题」，给出深度但易读的答案。',
      '',
      '输出要求：',
      '- 直接给答案，不要重复问题；不要套话',
      '- 使用 GFM Markdown：粗体、列表、行内代码、行内数学公式 $...$、必要时表格、必要时三反引号代码块',
      '- 当需要图示理解时可嵌入一段 ```mermaid 代码块（flowchart / sequenceDiagram / mindmap），节点 ≤ 10 个',
      '- 字数控制：300-700 字',
      '- 结构建议：①直接回答 ②原理/机制 ③典型例子或反例 ④可继续追问的方向',
      '- 不要编造事实；不确定的地方明确写「不确定」或「以官方文档为准」'
    ].join('\n')
    const userPayload = [
      `学习路线：${node.track.title}`,
      `当前节点：${node.title}`,
      cached.subtitle ? `节点子标题：${cached.subtitle}` : '',
      sectionDigest ? `已学到的小节摘要：\n${sectionDigest}` : '',
      '',
      `深入思考问题：${question}`
    ].filter(Boolean).join('\n')

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'user' as const, content: userPayload }
    ]
    const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: userPayload })
    const estIn = estimateMessagesTokens(messages)
    const startedAt = Date.now()
    try {
      await assertUserAiQuotaAvailable(app.prisma, userId, expectedRoute.providerId, estIn)
      const { route, iterator, getText } = routeChatStream(messages, undefined, 'chat', abortController.signal)
      send({ stage: 'start', route, index: body.index })
      for await (const chunk of iterator) {
        if (abortController.signal.aborted) break
        if (chunk.delta) send({ stage: 'delta', delta: chunk.delta, index: body.index })
        if (chunk.done) break
      }
      const answer = getText()
      const totalTokens = estIn + Math.max(0, Math.ceil(answer.length / 4))
      await commitUserAiQuotaUsage(app.prisma, userId, route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma, userId, provider: route.providerId, model: route.model,
        messages, responseText: answer, scene: 'chat', source: 'learn.node.deepdive',
        latencyMs: Date.now() - startedAt, status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity, questionIndex: body.index }
      }).catch(() => undefined)
      // 写回缓存
      if (answer && answer.trim()) {
        const nextAnswers = { ...existingAnswers, [cacheKey]: answer }
        const nextDoc = { ...cached, deepDiveAnswers: nextAnswers }
        await app.prisma.learnNode.update({
          where: { id },
          data: { cachedContent: nextDoc, cachedContentAt: new Date() }
        }).catch(() => undefined)
      }
      send({ stage: 'final', index: body.index, answer })
      send({ done: true })
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma, userId, provider: expectedRoute.providerId, model: expectedRoute.model,
        messages, scene: 'chat', source: 'learn.node.deepdive',
        latencyMs: Date.now() - startedAt, status: 'error',
        errorMessage: (error as Error).message,
        metadata: { routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity, questionIndex: body.index }
      }).catch(() => undefined)
      send({ error: (error as Error).message })
    } finally {
      try { reply.raw.end() } catch { /* ignore */ }
    }
  })

  // ── 节点推荐：根据已生成的节点内容，从社区帖子 + 视频里找相关学习资源 ──
  app.post('/learn/nodes/:id/recommendations', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = z.object({ force: z.boolean().optional() }).parse(req.body || {})
    const node = await loadOwnedNode(app, id, req.user!.sub)
    const userId = req.user!.sub

    const cached: any = (node as any).cachedContent
    if (!cached || typeof cached !== 'object' || cached.contentSchemaVersion !== 2) {
      throw app.httpErrors.badRequest('请先生成节点学习内容后再获取推荐')
    }

    // 命中节点级缓存
    if (!body.force && cached.recommendations && typeof cached.recommendations === 'object'
        && Array.isArray(cached.recommendations.posts) && Array.isArray(cached.recommendations.videos)) {
      return {
        cached: true,
        keywords: cached.recommendations.keywords || [],
        posts: cached.recommendations.posts,
        videos: cached.recommendations.videos
      }
    }

    // 1) AI 从节点内容提炼 3-5 个推荐关键词（用作社区检索的种子）
    const sectionDigest = Array.isArray(cached.sections)
      ? cached.sections.map((s: any) => `${s?.heading || ''}：${(s?.keyPoints || []).join('、').slice(0, 120)}`).filter(Boolean).join('\n')
      : ''
    const kwMessages = [
      {
        role: 'system' as const,
        content:
          '你是社区检索关键词生成助手。基于一个学习节点的内容，输出 3-5 个用于「检索社区帖子 / 视频」的关键词。\n' +
          '\n' +
          '只输出 JSON：{"keywords":["...","..."]}\n' +
          '\n' +
          '规则：\n' +
          '- 每个关键词 2-6 个字，必须是具体概念（如「FlashAttention」「LoRA 微调」），避免「学习」「教程」这类无信息量词\n' +
          '- 关键词面向中文社区，可以用通用术语\n' +
          '- 关键词数量 3-5 个'
      },
      {
        role: 'user' as const,
        content: [
          `节点标题：${node.title}`,
          cached.subtitle ? `节点子标题：${cached.subtitle}` : '',
          sectionDigest ? `小节摘要：\n${sectionDigest}` : ''
        ].filter(Boolean).join('\n')
      }
    ]
    let keywords: string[] = []
    try {
      const { text: kwText, route } = await routeChatResult(kwMessages, undefined, 'chat')
      const parsed = parseJsonBlock<{ keywords?: string[] }>(kwText)
      keywords = Array.isArray(parsed?.keywords)
        ? parsed!.keywords.map((k) => String(k).trim()).filter((k) => k && k.length >= 2 && k.length <= 32).slice(0, 6)
        : []
      await recordAiUsageLog({
        prisma: app.prisma, userId, provider: route.providerId, model: route.model,
        messages: kwMessages, responseText: kwText, scene: 'chat', source: 'learn.node.recommendations.keywords',
        latencyMs: 0, status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason }
      }).catch(() => undefined)
    } catch (err: any) {
      app.log.warn({ err, nodeId: id }, '推荐关键词生成失败，退化为节点标题作单关键词')
    }
    // 兜底：用节点标题里有意义的部分
    if (keywords.length === 0) {
      const fallback = String(node.title).replace(/[\s,，、。\-—_/]+/g, ' ').trim().slice(0, 24)
      if (fallback) keywords = [fallback]
    }
    if (keywords.length === 0) {
      return { cached: false, keywords: [], posts: [], videos: [] }
    }

    // 2) 检索帖子（限 PUBLIC、未删除、已 approved/suggested）
    const escapeForIlike = (s: string) => s.replace(/[%_]/g, (m) => `\\${m}`)
    const orConditionsPost: any[] = []
    for (const kw of keywords) {
      const esc = escapeForIlike(kw)
      orConditionsPost.push({ title: { contains: esc, mode: 'insensitive' } })
      orConditionsPost.push({ excerpt: { contains: esc, mode: 'insensitive' } })
    }
    // tag overlap（任意关键词在 tags 数组里出现就算命中）
    orConditionsPost.push({ tags: { hasSome: keywords } })

    const candidatePosts = await app.prisma.post.findMany({
      where: {
        deletedAt: null,
        visibility: 'PUBLIC' as any,
        reviewStatus: { in: ['approved', 'suggested'] },
        OR: orConditionsPost
      },
      select: {
        id: true, title: true, excerpt: true, cover: true, category: true, tags: true,
        score: true, likesCount: true, viewsCount: true, publishedAt: true, createdAt: true,
        author: { select: { id: true, username: true, nickname: true, avatar: true } }
      },
      orderBy: [{ score: 'desc' }, { publishedAt: 'desc' }],
      take: 24
    })

    // 3) 检索视频（含 semanticSummary / semanticTopics）
    const orConditionsVideo: any[] = []
    for (const kw of keywords) {
      const esc = escapeForIlike(kw)
      orConditionsVideo.push({ title: { contains: esc, mode: 'insensitive' } })
      orConditionsVideo.push({ description: { contains: esc, mode: 'insensitive' } })
      orConditionsVideo.push({ semanticSummary: { contains: esc, mode: 'insensitive' } } as any)
    }
    orConditionsVideo.push({ tags: { hasSome: keywords } })
    orConditionsVideo.push({ semanticTopics: { hasSome: keywords } } as any)

    const candidateVideos = await app.prisma.video.findMany({
      where: {
        reviewStatus: { in: ['approved', 'suggested'] },
        publishedAt: { not: null },
        OR: orConditionsVideo
      },
      select: {
        id: true, title: true, description: true, cover: true, duration: true, tags: true,
        viewsCount: true, likesCount: true, publishedAt: true,
        // @ts-ignore（运行时 prisma 已 generate）
        semanticSummary: true, semanticTopics: true,
        author: { select: { id: true, username: true, nickname: true, avatar: true } }
      } as any,
      orderBy: [{ viewsCount: 'desc' }, { publishedAt: 'desc' }],
      take: 24
    })

    // 4) 评分：tag/topic 命中权重高，标题命中次之，正文/描述命中再次
    const scoreItem = (
      fields: { title?: string; excerpt?: string; description?: string; tags?: string[]; semanticTopics?: string[]; semanticSummary?: string }
    ): number => {
      let s = 0
      const title = (fields.title || '').toLowerCase()
      const body = ((fields.excerpt || '') + ' ' + (fields.description || '') + ' ' + (fields.semanticSummary || '')).toLowerCase()
      const tags = (fields.tags || []).map((t) => t.toLowerCase())
      const topics = (fields.semanticTopics || []).map((t) => t.toLowerCase())
      for (const kw of keywords) {
        const k = kw.toLowerCase()
        if (topics.includes(k)) s += 5
        if (tags.includes(k)) s += 3
        if (title.includes(k)) s += 2
        if (body.includes(k)) s += 1
      }
      return s
    }
    const scoredPosts = candidatePosts.map((p) => ({ raw: p, s: scoreItem({ title: p.title, excerpt: p.excerpt, tags: p.tags || [] }) }))
      .filter((p) => p.s > 0)
      .sort((a, b) => b.s - a.s || ((b.raw.score || 0) - (a.raw.score || 0)))
      .slice(0, 6)
      .map((p) => ({
        kind: 'post' as const,
        id: p.raw.id, title: p.raw.title, excerpt: p.raw.excerpt, cover: p.raw.cover, category: p.raw.category,
        tags: p.raw.tags, likesCount: p.raw.likesCount, viewsCount: p.raw.viewsCount,
        publishedAt: p.raw.publishedAt, author: p.raw.author, matchScore: p.s
      }))

    const scoredVideos = candidateVideos.map((v: any) => ({
      raw: v,
      s: scoreItem({ title: v.title, description: v.description, tags: v.tags || [], semanticTopics: v.semanticTopics || [], semanticSummary: v.semanticSummary || '' })
    }))
      .filter((v: any) => v.s > 0)
      .sort((a: any, b: any) => b.s - a.s || ((b.raw.viewsCount || 0) - (a.raw.viewsCount || 0)))
      .slice(0, 6)
      .map((v: any) => ({
        kind: 'video' as const,
        id: v.raw.id, title: v.raw.title, description: v.raw.description,
        cover: v.raw.cover, duration: v.raw.duration, tags: v.raw.tags,
        viewsCount: v.raw.viewsCount, likesCount: v.raw.likesCount, publishedAt: v.raw.publishedAt,
        semanticSummary: v.raw.semanticSummary, semanticTopics: v.raw.semanticTopics,
        author: v.raw.author, matchScore: v.s
      }))

    // 5) 写回节点缓存
    const nextDoc = { ...cached, recommendations: { keywords, posts: scoredPosts, videos: scoredVideos, generatedAt: new Date().toISOString() } }
    await app.prisma.learnNode.update({
      where: { id },
      data: { cachedContent: nextDoc, cachedContentAt: new Date() }
    }).catch(() => undefined)

    return { cached: false, keywords, posts: scoredPosts, videos: scoredVideos }
  })

  // ── Widget 生成接口（根据 widgetType + widgetOutline 生成自包含 HTML + Teacher Actions）──
  app.post('/learn/nodes/:id/widget', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = generateWidgetBody.parse(req.body)
    const node = await loadOwnedNode(app, id, req.user!.sub)

    const { widgetType, widgetOutline, nodeContext } = body
    const concept = (widgetOutline as any).concept || node.title

    // 根据 widgetType 构建专用 prompt
    let widgetSystemPrompt: string
    switch (widgetType) {
      case 'simulation':
        widgetSystemPrompt = buildSimulationPrompt(concept, widgetOutline)
        break
      case 'diagram':
        widgetSystemPrompt = buildDiagramPrompt(concept, widgetOutline)
        break
      case 'code':
        widgetSystemPrompt = buildCodePrompt(concept, widgetOutline)
        break
      case 'mindmap':
        widgetSystemPrompt = buildMindmapPrompt(concept, widgetOutline)
        break
      default:
        throw app.httpErrors.badRequest(`不支持的 widgetType: ${widgetType}`)
    }

    const widgetUserContent = [
      `学习路线：${node.track.title}`,
      `当前节点：${node.title}`,
      node.description ? `节点说明：${node.description}` : '',
      nodeContext ? `学习上下文：${nodeContext}` : ''
    ].filter(Boolean).join('\n')

    const messages = [
      { role: 'system' as const, content: widgetSystemPrompt },
      { role: 'user' as const, content: widgetUserContent }
    ]
    const expectedRoute = resolveModelRoute({ scene: 'chat', taskInput: widgetUserContent })
    const estimatedInputTokens = estimateMessagesTokens(messages)
    const startedAt = Date.now()

    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user!.sub, expectedRoute.providerId, estimatedInputTokens)
      const { route, text } = await routeChatResult(messages, undefined, 'chat')
      const totalTokens = estimatedInputTokens + Math.max(0, Math.ceil(text.length / 4))
      await commitUserAiQuotaUsage(app.prisma, req.user!.sub, route.providerId, totalTokens)
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: route.providerId,
        model: route.model,
        messages,
        responseText: text,
        scene: 'chat',
        source: 'learn.node.widget',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: { widgetType, routeSource: route.source, routeReason: route.reason, complexity: route.complexity }
      }).catch(() => undefined)

      // 提取 HTML
      const html = extractWidgetHtml(text)
      // 提取 widget config
      const widgetConfig = html ? extractWidgetConfig(html) : null

      // 生成 Teacher Actions
      let teacherActions: any[] | null = null
      try {
        teacherActions = await generateTeacherActions(widgetType, concept, node.title, widgetConfig, app, req)
      } catch { /* teacher actions 生成失败不影响主流程 */ }

      return {
        widgetType,
        html: html || '',
        widgetConfig,
        teacherActions
      }
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages,
        scene: 'chat',
        source: 'learn.node.widget',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: (error as Error).message,
        metadata: { widgetType, routeSource: expectedRoute.source, routeReason: expectedRoute.reason, complexity: expectedRoute.complexity }
      }).catch(() => undefined)
      throw error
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
    const atts = body.attachments || []
    const messagesWithText = atts.length ? injectTextAttachments(messages, atts) : messages
    const baseChatMessages = buildProposeMessages(messagesWithText, body.lockedNodes)
    const imageAtts = atts.filter((a) => a.kind === 'image' && a.dataUrl)
    const hasImages = imageAtts.length > 0
    const modelHint = hasImages ? 'gpt-4o-mini' : undefined
    const chatMessages: any[] = hasImages
      ? buildMultimodalMessages(baseChatMessages, imageAtts)
      : baseChatMessages
    const taskInputForRoute = baseChatMessages.map((m) => m.content).join('\n')
    const expectedRoute = resolveModelRoute({ scene: 'chat', modelHint, taskInput: taskInputForRoute })
    const estimatedInputTokens = estimateMessagesTokens(baseChatMessages)
    const startedAt = Date.now()
    try {
      await assertUserAiQuotaAvailable(app.prisma, req.user!.sub, expectedRoute.providerId, estimatedInputTokens)
      const { route, iterator, getText } = routeChatStream(chatMessages, modelHint, 'chat', abortController.signal)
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
        messages: baseChatMessages,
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
      const replyText = extractReplyFromAi(responseText, parsed)
      const summaryText = String(parsed?.summary || '').trim().slice(0, 500)

      if (!isReady) {
        // AI 还在反问，不输出 plan
        send({
          done: true,
          originalPrompt,
          ready: false,
          reply: replyText || '我还需要再多了解一下你的情况，能告诉我你目前的基础，以及平时主要用碎片化时间还是大块完整时间来学习吗？',
          summary: '',
          options: extractOptions(parsed),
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
          options: extractOptions(parsed),
          plan: nodes.length ? { title, description, nodes: nodes.slice(0, 15) } : null
        })
      }
    } catch (error) {
      await recordAiUsageLog({
        prisma: app.prisma,
        userId: req.user!.sub,
        provider: expectedRoute.providerId,
        model: expectedRoute.model,
        messages: baseChatMessages,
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

// ══════════════════════════════════════════════════════════════
// Widget 生成辅助函数
// ══════════════════════════════════════════════════════════════

function buildSimulationPrompt(concept: string, outline: Record<string, unknown>): string {
  const keyVars = Array.isArray(outline.keyVariables) ? (outline.keyVariables as string[]).join('、') : ''
  return (
    '你是一个交互式物理/数学/科学模拟组件生成器。请生成一个自包含的 HTML 文件，实现可交互的模拟演示。\n' +
    '\n' +
    '## 核心要求\n' +
    `- 概念：${concept}\n` +
    (keyVars ? `- 可调节变量：${keyVars}\n` : '') +
    '- 输出一个完整的 HTML5 文档（<!DOCTYPE html> 开头，</html> 结尾）\n' +
    '- 使用 Canvas 或 SVG 实现可视化动画\n' +
    '- 包含滑块/按钮等交互控件，让用户调节参数并实时看到效果\n' +
    '- 移动端友好：控件不遮挡画布，使用 flex 布局\n' +
    '- 必须有明显的视觉动画（物体移动、旋转、颜色变化等）\n' +
    '\n' +
    '## 嵌入 Widget Config\n' +
    '在 HTML 中嵌入一个 <script type="application/json" id="widget-config"> 标签，包含：\n' +
    '```json\n' +
    '{\n' +
    '  "type": "simulation",\n' +
    `  "concept": "${concept}",\n` +
    '  "description": "...",\n' +
    '  "variables": [{ "name": "...", "label": "...", "min": 0, "max": 100, "default": 50, "unit": "..." }]\n' +
    '}\n' +
    '```\n' +
    '\n' +
    '## 元素 ID 命名约定\n' +
    '- 滑块：id="{variable_name}-slider"\n' +
    '- 按钮：id="start-btn", id="reset-btn"\n' +
    '- 数值显示：id="{variable_name}-display"\n' +
    '\n' +
    '## postMessage 监听器（必须包含）\n' +
    '```javascript\n' +
    'window.addEventListener("message", function(event) {\n' +
    '  const { type, target, state, content } = event.data;\n' +
    '  switch (type) {\n' +
    '    case "SET_WIDGET_STATE":\n' +
    '      if (state) Object.entries(state).forEach(([key, value]) => {\n' +
    '        const el = document.getElementById(key + "-slider");\n' +
    '        if (el) { el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); }\n' +
    '      });\n' +
    '      break;\n' +
    '    case "HIGHLIGHT_ELEMENT":\n' +
    '      const hl = document.querySelector(target);\n' +
    '      if (hl) { hl.style.outline = "3px solid #8b5cf6"; setTimeout(() => hl.style.outline = "", 3000); }\n' +
    '      break;\n' +
    '  }\n' +
    '});\n' +
    '```\n' +
    '\n' +
    '## 质量检查\n' +
    '- 启动后有明显的视觉动画\n' +
    '- 重置按钮能恢复初始状态\n' +
    '- 控件不遮挡画布\n' +
    '- 只输出 HTML，不要 markdown 代码块包裹\n' +
    '- 使用中文标签和说明'
  )
}

function buildDiagramPrompt(concept: string, outline: Record<string, unknown>): string {
  const diagramType = (outline.diagramType as string) || 'flowchart'
  return (
    '你是一个交互式图表组件生成器。请生成一个自包含的 HTML 文件，实现可交互的知识图/流程图/架构图。\n' +
    '\n' +
    '## 核心要求\n' +
    `- 概念：${concept}\n` +
    `- 图表类型：${diagramType}\n` +
    '- 输出一个完整的 HTML5 文档\n' +
    '- 使用 SVG 实现节点和连线\n' +
    '- 节点可点击展开详情\n' +
    '- 支持渐进式揭示（首次只显示第一个节点，点击后逐步展开）\n' +
    '- 高对比度：深色背景 + 白色节点文字\n' +
    '- 连线从节点边缘出发（考虑节点尺寸）\n' +
    '\n' +
    '## 嵌入 Widget Config\n' +
    '在 HTML 中嵌入 <script type="application/json" id="widget-config">：\n' +
    '```json\n' +
    '{\n' +
    '  "type": "diagram",\n' +
    `  "diagramType": "${diagramType}",\n` +
    '  "description": "...",\n' +
    '  "nodes": [{ "id": "n1", "label": "...", "details": "..." }],\n' +
    '  "edges": [{ "from": "n1", "to": "n2", "label": "..." }],\n' +
    '  "revealOrder": ["n1", "n2", "n3"]\n' +
    '}\n' +
    '```\n' +
    '\n' +
    '## 元素 ID 命名约定\n' +
    '- 节点：id="n1", id="n2"...\n' +
    '- 连线：id="edge-n1-n2"\n' +
    '\n' +
    '## postMessage 监听器（必须包含）\n' +
    '同 simulation 类型的 postMessage 监听器，支持 SET_WIDGET_STATE、HIGHLIGHT_ELEMENT、REVEAL_ELEMENT。\n' +
    '\n' +
    '## 质量检查\n' +
    '- 节点不重叠\n' +
    '- 连线不穿过其他节点\n' +
    '- 移动端可用\n' +
    '- 只输出 HTML，不要 markdown 代码块包裹\n' +
    '- 使用中文标签和说明'
  )
}

function buildMindmapPrompt(concept: string, outline: Record<string, unknown>): string {
  const focus = (outline.concept as string) || concept
  return (
    '你是一个交互式思维导图组件生成器。请生成一个自包含的 HTML 文件，使用 Mermaid mindmap 渲染知识脉络，并叠加可交互的折叠/展开层。\n' +
    '\n' +
    '## 核心要求\n' +
    `- 主题：${focus}\n` +
    '- 单一 HTML 文档，含 <!DOCTYPE html>\n' +
    '- 通过 CDN 引入 mermaid 11：<script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>\n' +
    '- 页面打开后调用 mermaid.initialize({ startOnLoad: true, securityLevel: "strict", theme: "default", mindmap: { padding: 20 } }) 渲染 mindmap\n' +
    '- mindmap 节点数 8-18 个；层级 3-4 层；每层节点用 mermaid mindmap 语法的缩进表达层级\n' +
    '- 中文节点标签必须放在 (("..."))、["..."]、(..) 等 mermaid 兼容包裹中，避免特殊字符破坏语法\n' +
    '- 渲染完成后（mermaid 渲染回调 / setTimeout 700ms 后）：\n' +
    '  - 找到所有 .mindmap-node g.section（即 2 级以下节点），为它们绑定 click：toggle "collapsed" 类，让该节点的子树（连出的 edge 与节点）display:none / display:block\n' +
    '  - 把 1 级根节点设为始终展开\n' +
    '  - 折叠状态用一个 [+] / [-] 数字角标提示，加在节点 right-top\n' +
    '- 节点点击高亮：toggle "highlighted" 类，highlighted 时 stroke:#ffaa33 stroke-width:3\n' +
    '- 顶部右上角放一个「全部展开 / 全部收起」按钮\n' +
    '- 深色背景 #0b0f1a + 白色节点文字 + #ffaa33 主色调；连线浅灰半透明\n' +
    '- 移动端 viewport meta 必加；mindmap SVG 宽度 100% 自适应\n' +
    '\n' +
    '## 嵌入 Widget Config\n' +
    '在 HTML 中嵌入 <script type="application/json" id="widget-config">：\n' +
    '```json\n' +
    '{\n' +
    '  "type": "mindmap",\n' +
    '  "description": "本思维导图覆盖 XXX 的主要分支与关键概念",\n' +
    '  "rootLabel": "...",\n' +
    '  "branches": [{ "id": "b1", "label": "...", "children": [{ "id": "b1-1", "label": "..." }] }]\n' +
    '}\n' +
    '```\n' +
    '\n' +
    '## postMessage 监听器（必须包含）\n' +
    '父页面会通过 window.postMessage 发送以下事件，请监听并响应：\n' +
    '- { type: "HIGHLIGHT_ELEMENT", target: "<节点 label 或 id>" } → 找到匹配节点添加 highlighted 类 3 秒后清除\n' +
    '- { type: "REVEAL_ELEMENT", target: "<节点 label 或 id>" } → 若该节点的祖先链有 collapsed，逐级展开\n' +
    '- { type: "SET_WIDGET_STATE", state: { collapse: ["<id>", ...] } } → 设置折叠态\n' +
    '\n' +
    '## 质量检查\n' +
    '- mermaid mindmap 语法务必正确，节点缩进对齐\n' +
    '- 所有 click 监听器在 mermaid 渲染回调里绑定，不能在 SVG 还没出来前绑定\n' +
    '- 节点不允许重叠（mermaid 自动布局即可）\n' +
    '- 只输出 HTML，不要 markdown 代码块包裹\n' +
    '- 使用中文标签和说明'
  )
}

function buildCodePrompt(concept: string, outline: Record<string, unknown>): string {
  const language = (outline.language as string) || 'python'
  return (
    '你是一个交互式代码练习组件生成器。请生成一个自包含的 HTML 文件，实现可编辑、可运行的代码练习环境。\n' +
    '\n' +
    '## 核心要求\n' +
    `- 概念：${concept}\n` +
    `- 编程语言：${language}\n` +
    '- 输出一个完整的 HTML5 文档\n' +
    '- 使用 CodeMirror CDN 实现代码编辑器（带语法高亮）\n' +
    (language === 'python'
      ? '- 使用 Pyodide CDN 实现 Python 运行时（必须 import sys 和 io 后再重定向 stdout）\n'
      : '- 使用浏览器原生 JavaScript 执行\n') +
    '- 包含运行按钮、输出面板、测试用例验证\n' +
    '- 提供渐进式提示按钮\n' +
    '- 移动端友好：编辑器在上，输出在下\n' +
    '\n' +
    '## 嵌入 Widget Config\n' +
    '在 HTML 中嵌入 <script type="application/json" id="widget-config">：\n' +
    '```json\n' +
    '{\n' +
    '  "type": "code",\n' +
    `  "language": "${language}",\n` +
    '  "description": "...",\n' +
    '  "starterCode": "...",\n' +
    '  "testCases": [{ "id": "t1", "input": "...", "expected": "...", "description": "..." }],\n' +
    '  "hints": ["提示1", "提示2"],\n' +
    '  "solution": "..."\n' +
    '}\n' +
    '```\n' +
    '\n' +
    '## 元素 ID 命名约定\n' +
    '- 编辑器容器：id="code-editor"\n' +
    '- 运行按钮：id="run-btn"\n' +
    '- 输出面板：id="output-panel"\n' +
    '- 测试结果：id="test-results"\n' +
    '\n' +
    '## postMessage 监听器（必须包含）\n' +
    '同 simulation 类型的 postMessage 监听器，支持 SET_WIDGET_STATE（设置代码内容）、HIGHLIGHT_ELEMENT。\n' +
    '\n' +
    '## 质量检查\n' +
    '- 运行按钮正常工作\n' +
    '- 输出面板不遮挡编辑器\n' +
    '- 测试用例显示通过/失败\n' +
    '- 只输出 HTML，不要 markdown 代码块包裹\n' +
    '- 使用中文标签和说明'
  )
}

function extractWidgetHtml(response: string): string | null {
  // Strategy 1: Find complete HTML document
  const doctypeStart = response.indexOf('<!DOCTYPE html>')
  const htmlTagStart = response.indexOf('<html')
  const start = doctypeStart !== -1 ? doctypeStart : htmlTagStart
  if (start !== -1) {
    const htmlEnd = response.lastIndexOf('</html>')
    if (htmlEnd !== -1) return response.substring(start, htmlEnd + 7)
  }
  // Strategy 2: Extract from code block
  const codeBlockMatch = response.match(/```(?:html)?\s*([\s\S]*?)```/)
  if (codeBlockMatch) {
    const content = codeBlockMatch[1].trim()
    if (content.includes('<html') || content.includes('<!DOCTYPE')) return content
  }
  // Strategy 3: If response itself looks like HTML
  const trimmed = response.trim()
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) return trimmed
  return null
}

function extractWidgetConfig(html: string): Record<string, unknown> | null {
  const match = html.match(/<script type="application\/json" id="widget-config">([\s\S]*?)<\/script>/)
  if (!match) return null
  try { return JSON.parse(match[1]) } catch { return null }
}

async function generateTeacherActions(
  widgetType: string,
  concept: string,
  nodeTitle: string,
  widgetConfig: Record<string, unknown> | null,
  app: any,
  req: any
): Promise<any[] | null> {
  const systemPrompt = (
    '你是一个教学引导动作生成器。根据给定的交互组件信息，生成 3-5 个教师引导动作序列。\n' +
    '\n' +
    '## 动作类型\n' +
    '| type | 说明 | 用途 |\n' +
    '|------|------|------|\n' +
    '| speech | 语音旁白 | 解释概念、给出提示 |\n' +
    '| highlight | 高亮元素 | 引导注意力到特定 UI 元素 |\n' +
    '| annotation | 浮动标注 | 在元素旁显示说明文字 |\n' +
    '| setState | 设置状态 | 演示特定参数组合的效果 |\n' +
    '| reveal | 揭示隐藏内容 | 渐进式展示 |\n' +
    '\n' +
    '## 输出 JSON 格式\n' +
    '{\n' +
    '  "actions": [\n' +
    '    { "id": "intro", "type": "speech", "content": "...", "label": "开始" },\n' +
    '    { "id": "highlight_var", "type": "highlight", "target": "#angle-slider", "content": "...", "label": "..." },\n' +
    '    { "id": "demo", "type": "setState", "state": { "angle": 60 }, "content": "...", "label": "..." }\n' +
    '  ]\n' +
    '}\n' +
    '\n' +
    '## 规则\n' +
    '- 生成 3-5 个动作\n' +
    '- 第一个动作必须是 speech 类型，介绍组件\n' +
    '- label 简短（2-4 个字）\n' +
    '- target 使用 CSS 选择器，匹配组件中的元素 ID\n' +
    '- setState 的变量名必须匹配 widget config 中的变量定义\n' +
    '- 使用中文\n' +
    '- 只输出 JSON，不要有额外说明'
  )
  const userContent = [
    `组件类型：${widgetType}`,
    `概念：${concept}`,
    `节点：${nodeTitle}`,
    widgetConfig ? `Widget Config：${JSON.stringify(widgetConfig)}` : ''
  ].filter(Boolean).join('\n')

  const messages = [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: userContent }
  ]
  const { text } = await routeChatResult(messages, undefined, 'chat')
  const parsed = parseJsonBlock<{ actions: any[] }>(text)
  return parsed?.actions || null
}
