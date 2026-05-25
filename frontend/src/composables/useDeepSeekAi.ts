/**
 * useDeepSeekAi — 统一 AI 服务层
 *
 * 默认仅通过后端 API 调用，避免在前端暴露真实模型密钥。
 * 如需临时启用浏览器端直连回退，必须显式配置环境变量。
 */

import { AiApi, NoteApi } from '@/api/endpoints'
import type { AiMessage, AiScene } from '@/types'

/* ── 模型配置（预留多模型扩展） ── */
export interface ModelConfig {
  id: string
  label: string
  provider: string
  enabled: boolean
}

const DEEPSEEK_DIRECT_FALLBACK_ENABLED = import.meta.env.VITE_ENABLE_AI_DIRECT_FALLBACK === 'true'
const DEEPSEEK_DIRECT_KEY = String(import.meta.env.VITE_DEEPSEEK_WEB_FALLBACK_KEY || '').trim()
const DEEPSEEK_API_BASE = String(import.meta.env.VITE_DEEPSEEK_WEB_FALLBACK_BASE || 'https://api.deepseek.com').replace(/\/$/, '')

/* ── 预留模型列表 ── */
export const MODEL_PRESETS: ModelConfig[] = [
  { id: 'deepseek-chat', label: 'DeepSeek Chat', provider: 'deepseek', enabled: true },
  { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', provider: 'deepseek', enabled: true },
  { id: 'gpt-4.1', label: 'GPT-4.1', provider: 'openai', enabled: false },
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini', provider: 'openai', enabled: false },
  { id: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet', provider: 'anthropic', enabled: false },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'google', enabled: false },
  { id: 'qwen-max', label: 'Qwen-Max', provider: 'alibaba', enabled: false }
]

/* ── 消息类型 ── */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatResult {
  text: string
  model: string
  provider: string
  tokensUsed?: number
}

function canUseDirectFallback() {
  return DEEPSEEK_DIRECT_FALLBACK_ENABLED && Boolean(DEEPSEEK_DIRECT_KEY)
}

function extractAiErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object') {
    const object = error as Record<string, unknown>
    const response = object.response as { data?: unknown } | undefined
    if (response?.data && typeof response.data === 'object') {
      const data = response.data as Record<string, unknown>
      if (typeof data.message === 'string') return data.message
      if (typeof data.error === 'string') return data.error
    }
    if (typeof object.message === 'string') return object.message
  }
  return ''
}

function normalizeAiClientError(error: unknown): string {
  const message = extractAiErrorMessage(error).trim()
  if (!message) return 'AI 搜索服务暂时不可用，请稍后重试。'

  const userVisiblePatterns = [
    /请先登录/,
    /每日额度已用尽/,
    /免费额度已用完/,
    /钱包余额不足/,
    /请前往「钱包」充值/
  ]
  if (userVisiblePatterns.some((pattern) => pattern.test(message))) {
    return message.slice(0, 240)
  }

  const technicalPatterns = [
    /EXECABORT/i,
    /Transaction discarded/i,
    /Prisma/i,
    /\bP\d{4}\b/i,
    /database/i,
    /sql/i,
    /mysql/i,
    /tidb/i,
    /unknown column/i,
    /table .* doesn't exist/i,
    /query.*failed/i,
    /Stream error:/i,
    /connection.*(refused|reset|closed)/i,
    /network/i,
    /fetch/i,
    /timeout/i,
    /\b(500|502|503|504)\b/
  ]
  if (technicalPatterns.some((pattern) => pattern.test(message))) {
    return 'AI 搜索服务暂时不可用，请稍后重试。'
  }

  return message.length > 240 ? 'AI 搜索服务暂时不可用，请稍后重试。' : message
}

function throwBackendUnavailable(error: unknown): never {
  throw new Error(normalizeAiClientError(error))
}

/* ── DeepSeek 浏览器端直连 fallback（仅显式启用时可用） ── */
async function deepseekDirect(messages: ChatMessage[], opts: { maxTokens?: number; temperature?: number } = {}): Promise<ChatResult> {
  if (!canUseDirectFallback()) {
    throw new Error('浏览器端 AI 直连回退未启用')
  }

  const { maxTokens = 1024, temperature = 0.7 } = opts
  const response = await fetch(`${DEEPSEEK_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${DEEPSEEK_DIRECT_KEY}` },
    body: JSON.stringify({ model: 'deepseek-chat', messages, max_tokens: maxTokens, temperature, stream: false })
  })
  if (!response.ok) throw new Error(`DeepSeek API error: ${response.status}`)
  const data = await response.json()
  return {
    text: data.choices?.[0]?.message?.content?.trim() || '',
    model: 'deepseek-chat',
    provider: 'deepseek',
    tokensUsed: data.usage?.total_tokens
  }
}

/* ── 后端 API 调用 ── */
async function backendChat(messages: ChatMessage[], model?: string, scene: AiScene = 'chat'): Promise<ChatResult> {
  const aiMessages: AiMessage[] = messages.map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content }))
  const result = await AiApi.chat(aiMessages, model || 'deepseek-chat', scene)
  return {
    text: result.text,
    model: result.route?.model || model || 'deepseek-reasoner',
    provider: result.route?.providerId || 'deepseek'
  }
}

/* ── 公开 API ── */

/** AI 助手对话（默认仅走后端） */
export async function aiChat(messages: ChatMessage[], modelId?: string): Promise<ChatResult> {
  try {
    return await backendChat(messages, modelId, 'chat')
  } catch (error) {
    if (canUseDirectFallback()) {
      return await deepseekDirect(messages, { maxTokens: 2048, temperature: 0.7 })
    }
    throwBackendUnavailable(error)
  }
}

/** 幽灵续写（默认仅走后端） */
export async function aiGhost(prefix: string, suffix: string, noteTitle?: string, _modelId?: string): Promise<ChatResult> {
  try {
    const result = await AiApi.completeGhost(prefix, suffix, noteTitle)
    return {
      text: result.text,
      model: result.route?.model || 'deepseek-chat',
      provider: result.route?.providerId || 'deepseek'
    }
  } catch (error) {
    if (!canUseDirectFallback()) {
      throwBackendUnavailable(error)
    }
    const messages: ChatMessage[] = [
      { role: 'system', content: '你是写作助手。只输出最多 20 个字的高质量续写，不要解释。' },
      { role: 'user', content: `续写：\n【上文】${prefix.slice(-300)}\n【光标】▌\n【下文】${suffix.slice(0, 200)}\n请直接输出：` }
    ]
    return await deepseekDirect(messages, { maxTokens: 60, temperature: 0.8 })
  }
}

export interface InlineHistoryItem {
  role: 'user' | 'assistant'
  content: string
}

export interface InlineUploadedAttachment {
  name: string
  url: string
  size?: number
}

export interface InlineContext {
  selection?: string
  articleSummary?: string
  positionHint?: string
  beforeCursor?: string
  afterCursor?: string
  noteTitle?: string
  articleHeadings?: string[]
  currentSectionHeading?: string
  nearCursorText?: string
  currentParagraph?: string
  history?: InlineHistoryItem[]
  uploadedFiles?: InlineUploadedAttachment[]
}

/** 内联 AI 处理（默认仅走后端） */
export async function aiInline(
  instruction: string,
  context: InlineContext,
  modelId?: string
): Promise<ChatResult> {
  const hasSelection = Boolean(context.selection && context.selection.trim())
  const systemPrompt = hasSelection
    ? [
        '你是编辑助手。',
        '规则（按权重降序）：',
        '1. ⭐⭐⭐ 高权重：用户提供的【选中文本】是本次操作的主要目标，仅输出对选区的改写/续写/翻译等结果，不要重复无关内容。',
        '2. ⭐ 低权重：【笔记摘要】与【选区位置】仅用于理解上下文与保持风格，不要直接输出其内容。',
        '3. 直接输出最终替换选区的文本，不要加引号、解释或额外前缀。'
      ].join('\n')
    : [
        '你是写作助手。',
        '规则：',
        '1. ⭐ 低权重：将整篇【笔记内容】与【光标位置】作为上下文参考。',
        '2. 在光标位置插入一段符合指令的新内容，风格与全文一致。',
        '3. 直接输出要插入的文本，不要解释或重复已有段落。'
      ].join('\n')

  const userParts: string[] = []
  if (context.noteTitle) userParts.push(`笔记标题：${context.noteTitle}`)
  if (hasSelection) {
    userParts.push(`【选中文本】（⭐⭐⭐ 高权重）：\n${context.selection}`)
    if (context.positionHint) {
      userParts.push(`【选区位置】（⭐ 低权重）：${context.positionHint}`)
    }
    if (context.articleSummary) {
      userParts.push(`【笔记摘要】（⭐ 低权重，可省略）：\n${context.articleSummary.slice(0, 800)}`)
    }
  } else {
    if (context.positionHint) {
      userParts.push(`【光标位置】（⭐ 低权重）：${context.positionHint}`)
    }
    if (context.beforeCursor) {
      userParts.push(`【光标前文】：\n${context.beforeCursor.slice(-400)}`)
    }
    if (context.afterCursor) {
      userParts.push(`【光标后文】：\n${context.afterCursor.slice(0, 200)}`)
    }
    if (context.articleSummary) {
      userParts.push(`【笔记内容】（⭐ 低权重）：\n${context.articleSummary.slice(0, 1200)}`)
    }
  }
  userParts.push(`【操作指令】：${instruction}`)

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userParts.join('\n\n') }
  ]
  try {
    return await backendChat(messages, modelId, 'inline')
  } catch (error) {
    if (canUseDirectFallback()) {
      return await deepseekDirect(messages, { maxTokens: 1500, temperature: 0.6 })
    }
    throwBackendUnavailable(error)
  }
}

/** SSE 流式 AI 对话 */
export function aiChatStream(
  messages: ChatMessage[],
  onDelta: (text: string) => void,
  onDone: (fullText: string) => void,
  onError: (err: string) => void,
  model?: string,
  scene: AiScene = 'chat'
): AbortController {
  const controller = new AbortController()
  const streamUrl = AiApi.streamUrl()
  const aiMessages: AiMessage[] = messages.map((m) => ({ role: m.role as 'user' | 'assistant' | 'system', content: m.content }))

  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream' }
  const accessToken = (typeof localStorage !== 'undefined' && localStorage.getItem('kapibala.accessToken')) || ''
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  fetch(streamUrl, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ messages: aiMessages, model: model || 'deepseek-reasoner', scene }),
    signal: controller.signal
  }).then(async (response) => {
    if (!response.ok || !response.body) {
      onError(normalizeAiClientError(`Stream error: ${response.status}`))
      return
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let fullText = ''
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const payload = line.slice(6).trim()
        if (payload === '[DONE]') {
          onDone(fullText)
          return
        }
        try {
          const parsed = JSON.parse(payload)
          if (parsed.delta) {
            fullText += parsed.delta
            onDelta(parsed.delta)
          }
          if (parsed.error) {
            onError(normalizeAiClientError(parsed.error))
            return
          }
        } catch {
          // skip malformed payload
        }
      }
    }
    // 处理 stream 结束后残留在 buffer 中、尚未以换行符结尾的最后一帧
    if (buffer.startsWith('data: ')) {
      const payload = buffer.slice(6).trim()
      if (payload && payload !== '[DONE]') {
        try {
          const parsed = JSON.parse(payload)
          if (parsed.delta) {
            fullText += parsed.delta
            onDelta(parsed.delta)
          }
        } catch {
          // skip malformed
        }
      }
    }
    if (fullText) onDone(fullText)
  }).catch((err) => {
    if (err.name !== 'AbortError') onError(normalizeAiClientError(err))
  })

  return controller
}

/** 幽灵续写流式版本 */
export function aiGhostStream(
  prefix: string,
  suffix: string,
  noteTitle: string,
  onDelta: (text: string) => void,
  onDone: (fullText: string) => void,
  onError: (err: string) => void
): AbortController {
  const messages: ChatMessage[] = [
    { role: 'system', content: '你是写作助手。只输出高质量续写（1-2句话），不要解释，不要带引号。' },
    { role: 'user', content: `${noteTitle ? `笔记：${noteTitle}\n` : ''}续写：\n【上文】${prefix.slice(-400)}\n【光标】▌\n【下文】${suffix.slice(0, 200)}\n请直接输出：` }
  ]
  return aiChatStream(messages, onDelta, onDone, onError, undefined, 'ghost')
}

/** 上传文件到后端 */
export async function uploadFile(file: File): Promise<{ id: string; url: string; size: number }> {
  return await NoteApi.uploadAttachmentFile(file)
}

/** 获取模型列表 */
export function getAllModels(): ModelConfig[] { return MODEL_PRESETS }
export function getAvailableModels(): ModelConfig[] { return MODEL_PRESETS.filter((m) => m.enabled) }

/** 内联 AI 流式处理 — 商业级体验 */
export function aiInlineStream(
  instruction: string,
  context: InlineContext,
  onDelta: (text: string) => void,
  onDone: (fullText: string) => void,
  onError: (err: string) => void,
  modelId?: string
): AbortController {
  const hasSelection = Boolean(context.selection && context.selection.trim())
  const systemPrompt = hasSelection
    ? [
        '你是一位专业的内联文字编辑助手，擅长改写、扩写、润色、翻译和纠错。',
        '严格规则：',
        '1. 本次处于【选中模式】，【选中文本】是唯一高权重操作目标。',
        '2. 【选区前后文】和【历史对话】只用于理解语境、语气和术语，不要复述。',
        '3. 直接输出最终要替换选中文本的内容，不要加引号、解释、标题、前缀或列表说明。',
        '4. 保持原文 Markdown/LaTeX/普通文本格式风格，确保结果可无缝替换原选区。'
      ].join('\n')
    : [
        '你是一位专业的内联写作助手，擅长根据光标上下文生成可直接插入的内容。',
        '严格规则：',
        '1. 本次处于【非选中模式】，请在光标位置生成新内容。',
        '2. 文章标题、各级标题、当前段落标题、光标上下文和当前段落全文用于保持结构与风格一致。',
        '3. 直接输出要插入的文本，不要加引号、解释、标题、前缀或“以下是”。',
        '4. 不要重复已有段落；如果用户要求续写，应从光标处自然接续。'
      ].join('\n')

  const userParts: string[] = []
  if (context.noteTitle) userParts.push(`【文章标题】：${context.noteTitle}`)
  if (hasSelection) {
    userParts.push(`【选中文本】（最高权重）：\n${context.selection}`)
    if (context.beforeCursor) userParts.push(`【选区前 100 字】：\n${context.beforeCursor.slice(-100)}`)
    if (context.afterCursor) userParts.push(`【选区后 100 字】：\n${context.afterCursor.slice(0, 100)}`)
  } else {
    if (context.articleHeadings?.length) userParts.push(`【文章各段落标题】：\n${context.articleHeadings.join('\n')}`)
    if (context.currentSectionHeading) userParts.push(`【光标所在段落标题】：${context.currentSectionHeading}`)
    if (context.nearCursorText) userParts.push(`【光标上下 50 字】：\n${context.nearCursorText}`)
    if (context.currentParagraph) userParts.push(`【光标所在段落全文】：\n${context.currentParagraph.slice(0, 1200)}`)
    if (context.positionHint) userParts.push(`【光标位置】：${context.positionHint}`)
    if (context.beforeCursor) userParts.push(`【光标前文补充】：\n${context.beforeCursor.slice(-200)}`)
    if (context.afterCursor) userParts.push(`【光标后文补充】：\n${context.afterCursor.slice(0, 200)}`)
  }
  if (context.uploadedFiles?.length) {
    userParts.push(`【用户上传的参考文件】：\n${context.uploadedFiles.map((file) => `- ${file.name}: ${file.url}`).join('\n')}`)
  }
  if (context.history?.length) {
    userParts.push(`【历史对话】（仅供参考）：\n${context.history.slice(-6).map((item) => `${item.role === 'user' ? '用户' : 'AI'}：${item.content}`).join('\n')}`)
  }
  if (context.articleSummary && !hasSelection) {
    userParts.push(`【文章摘要】（低权重）：\n${context.articleSummary.slice(0, 800)}`)
  }
  userParts.push(`【操作指令】：${instruction}`)

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userParts.join('\n\n') }
  ]

  return aiChatStream(messages, onDelta, onDone, onError, modelId, 'inline')
}
