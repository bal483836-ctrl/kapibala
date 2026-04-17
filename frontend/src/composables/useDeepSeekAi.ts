/**
 * useDeepSeekAi — 直连 DeepSeek API 的 AI 服务模块
 *
 * 当前阶段直接调用 DeepSeek API 实现 AI 功能：
 *   - chat: AI 助手对话
 *   - ghost: 幽灵续写（根据上下文自动补全）
 *   - inline: 内联 AI 处理（选中文本后 Alt+I）
 *
 * 后续可替换为后端统一路由，支持多模型切换。
 * 预留 ModelConfig 接口，方便接入 OpenAI / Claude / Gemini / Qwen 等。
 */

/* ── 模型配置（预留多模型扩展） ── */
export interface ModelConfig {
  id: string
  label: string
  provider: string
  apiBase: string
  apiKey: string
  model: string
  enabled: boolean
}

const DEEPSEEK_CONFIG: ModelConfig = {
  id: 'deepseek-chat',
  label: 'DeepSeek Chat',
  provider: 'deepseek',
  apiBase: 'https://api.deepseek.com/v1',
  apiKey: 'sk-e6be56c752ee4906a7f5a4ce2c4de9fd',
  model: 'deepseek-chat',
  enabled: true
}

/* ── 预留模型列表（后续可从后端获取） ── */
export const MODEL_PRESETS: ModelConfig[] = [
  DEEPSEEK_CONFIG,
  {
    id: 'gpt-4.1',
    label: 'GPT-4.1',
    provider: 'openai',
    apiBase: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4.1',
    enabled: false
  },
  {
    id: 'claude-3.5',
    label: 'Claude 3.5',
    provider: 'anthropic',
    apiBase: 'https://api.anthropic.com/v1',
    apiKey: '',
    model: 'claude-3-5-sonnet-20241022',
    enabled: false
  },
  {
    id: 'gemini-2.5',
    label: 'Gemini 2.5',
    provider: 'google',
    apiBase: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: '',
    model: 'gemini-2.5-flash',
    enabled: false
  },
  {
    id: 'qwen-max',
    label: 'Qwen-Max',
    provider: 'alibaba',
    apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: '',
    model: 'qwen-max',
    enabled: false
  }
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

/* ── 获取当前可用配置 ── */
function getConfig(modelId?: string): ModelConfig {
  if (modelId) {
    const found = MODEL_PRESETS.find(m => m.id === modelId && m.enabled)
    if (found) return found
  }
  return DEEPSEEK_CONFIG
}

/* ── 通用 OpenAI 兼容 API 调用 ── */
async function callOpenAICompatible(
  config: ModelConfig,
  messages: ChatMessage[],
  options: { maxTokens?: number; temperature?: number; stream?: boolean } = {}
): Promise<ChatResult> {
  const { maxTokens = 1024, temperature = 0.7 } = options

  const response = await fetch(`${config.apiBase}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false
    })
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'Unknown error')
    throw new Error(`AI API error (${response.status}): ${errorText}`)
  }

  const data = await response.json()
  const choice = data.choices?.[0]
  return {
    text: choice?.message?.content?.trim() || '',
    model: config.model,
    provider: config.provider,
    tokensUsed: data.usage?.total_tokens
  }
}

/* ── 公开 API ── */

/** AI 助手对话 */
export async function aiChat(
  messages: ChatMessage[],
  modelId?: string
): Promise<ChatResult> {
  const config = getConfig(modelId)
  return callOpenAICompatible(config, messages, { maxTokens: 2048, temperature: 0.7 })
}

/** 幽灵续写 */
export async function aiGhost(
  prefix: string,
  suffix: string,
  noteTitle?: string,
  modelId?: string
): Promise<ChatResult> {
  const config = getConfig(modelId)
  const systemPrompt = [
    '你是一个智能写作助手，负责为用户续写文本。',
    '请根据前文和后文的上下文，自然地续写 1-2 句话。',
    '要求：简洁、自然、与上下文连贯，不要重复已有内容。',
    '只输出续写的文本，不要任何解释或标记。'
  ].join('\n')

  const userPrompt = [
    noteTitle ? `笔记标题：${noteTitle}` : '',
    `前文：${prefix.slice(-300)}`,
    suffix ? `后文：${suffix.slice(0, 200)}` : '',
    '请续写：'
  ].filter(Boolean).join('\n')

  return callOpenAICompatible(config, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ], { maxTokens: 120, temperature: 0.8 })
}

/** 内联 AI 处理 */
export async function aiInline(
  selection: string,
  instruction: string,
  noteContext?: string,
  modelId?: string
): Promise<ChatResult> {
  const config = getConfig(modelId)
  const systemPrompt = [
    '你是一个智能编辑助手，负责对用户选中的文本执行指定操作。',
    '常见操作：润色、翻译、续写、解释、总结、改写等。',
    '请直接输出处理后的结果，不要任何多余的解释。'
  ].join('\n')

  const userPrompt = [
    noteContext ? `笔记上下文：${noteContext.slice(0, 500)}` : '',
    `选中文本：${selection || '（无选中）'}`,
    `操作指令：${instruction}`
  ].filter(Boolean).join('\n')

  return callOpenAICompatible(config, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ], { maxTokens: 1500, temperature: 0.6 })
}

/** 获取可用模型列表（预留接口） */
export function getAvailableModels(): ModelConfig[] {
  return MODEL_PRESETS.filter(m => m.enabled)
}

/** 获取所有模型列表（含未启用的，用于 UI 展示） */
export function getAllModels(): ModelConfig[] {
  return MODEL_PRESETS
}
