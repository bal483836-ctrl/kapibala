import { env } from '../config/index.js'
import { acquireKey, reportKeySuccess, reportKeyFailure, hasAvailableCapacity, type KeyPoolProviderId } from './ai-key-pool.js'

export type ChatRole = 'user' | 'assistant' | 'system'
export type ChatMessage = { role: ChatRole; content: string }
export type AiProviderId = 'deepseek' | 'kimi' | 'openai' | 'anthropic' | 'mock'
export type AiScene = 'chat' | 'ghost' | 'inline' | 'router'
export type TaskComplexity = 'simple' | 'complex'

export interface AvailableModel {
  id: string
  label: string
  provider: AiProviderId
  enabled: boolean
  kind: 'chat' | 'reasoning' | 'small' | 'fallback'
  recommendedFor: AiScene[]
  description: string
}

export interface RoutingConfigSummary {
  strategy: 'builtin' | 'custom'
  defaultModel: string
  simpleTaskModel: string
  complexTaskModel: string
  ghostModel: string
  inlineModel: string
  fallbackModel: string
}

export interface RouteResolution {
  providerId: AiProviderId
  model: string
  label: string
  scene: AiScene
  complexity: TaskComplexity
  source: 'hint' | 'scene-default' | 'fallback'
  reason: string
}

export interface ChatRouteResult {
  text: string
  route: RouteResolution
}

export interface GhostRouteResult {
  text: string
  route: RouteResolution
}

export interface ChatStreamChunk {
  delta: string
  done: boolean
}

interface AiProvider {
  id: AiProviderId
  chat(messages: ChatMessage[], model: string): Promise<string>
  stream?(messages: ChatMessage[], model: string, signal?: AbortSignal): AsyncIterable<ChatStreamChunk>
}

interface ResolveRouteInput {
  scene?: AiScene
  modelHint?: string
  taskInput?: string
  enabledProviders?: AiProviderId[]
  config?: Partial<RoutingConfigSummary>
}

const MODEL_ALIAS_MAP: Record<string, string> = {
  'deepseek-v3': 'deepseek-chat',
  'deepseek v3': 'deepseek-chat',
  'deepseek-chat': 'deepseek-chat',
  'deepseek chat': 'deepseek-chat',
  'deepseek-r1': 'deepseek-reasoner',
  'deepseek r1': 'deepseek-reasoner',
  'deepseek-reasoner': 'deepseek-reasoner',
  'deepseek reasoner': 'deepseek-reasoner',
  'deepseek-v4-pro': 'deepseek-v4-pro',
  'deepseek v4 pro': 'deepseek-v4-pro',
  'deepseek-v4-flash': 'deepseek-v4-flash',
  'deepseek v4 flash': 'deepseek-v4-flash',
  'kimi': 'kimi-k2.6',
  'kimi-k2.6': 'kimi-k2.6',
  'kimi k2.6': 'kimi-k2.6',
  'kimi-k2.5': 'kimi-k2.5',
  'kimi k2.5': 'kimi-k2.5',
  'kimi-k2-0905-preview': 'kimi-k2-0905-preview',
  'kimi-k2-turbo-preview': 'kimi-k2-turbo-preview',
  'kimi-k2-thinking': 'kimi-k2-thinking',
  'kimi-k2-thinking-turbo': 'kimi-k2-thinking-turbo',
  'moonshot-v1-8k': 'moonshot-v1-8k',
  'moonshot-v1-32k': 'moonshot-v1-32k',
  'moonshot-v1-128k': 'moonshot-v1-128k',
  'gpt-4.1': 'gpt-4.1',
  'gpt 4.1': 'gpt-4.1',
  'gpt-4o-mini': 'gpt-4o-mini',
  'gpt 4o mini': 'gpt-4o-mini',
  'claude 3.5': 'claude-3-5-sonnet-latest',
  'claude-3.5': 'claude-3-5-sonnet-latest',
  'claude sonnet': 'claude-3-5-sonnet-latest',
  'claude-3-5-sonnet-latest': 'claude-3-5-sonnet-latest',
  'claude-sonnet-4-6': 'claude-sonnet-4-6',
  'gemini 2.5': 'gemini-2.5-flash',
  'gemini-2.5': 'gemini-2.5-flash',
  'gemini-2.5-flash': 'gemini-2.5-flash',
  'qwen-max': 'qwen-max',
  'qwen max': 'qwen-max'
}

function sanitizeModelKey(input?: string | null): string {
  return (input || '').trim().toLowerCase()
}

export function normalizeModelId(input?: string | null): string {
  const normalized = sanitizeModelKey(input)
  if (!normalized) return ''
  return MODEL_ALIAS_MAP[normalized] || normalized.replace(/\s+/g, '-')
}

export function inferTaskComplexity(taskInput = '', scene: AiScene = 'chat'): TaskComplexity {
  if (scene === 'ghost') return 'simple'
  const text = taskInput.trim()
  if (!text) return 'simple'
  if (text.length > 800) return 'complex'
  if (/架构|设计|规划|推导|分步骤|复杂|重构|部署|性能|并发|安全|支付|数据库|迁移|多轮|调研|分析/.test(text)) return 'complex'
  return 'simple'
}

function providerForModel(model: string): AiProviderId | null {
  const normalized = normalizeModelId(model)
  if (!normalized) return null
  if (normalized.startsWith('deepseek')) return 'deepseek'
  if (normalized.startsWith('kimi') || normalized.startsWith('moonshot')) return 'kimi'
  if (normalized.startsWith('gpt') || normalized.startsWith('openai') || normalized.startsWith('o')) return 'openai'
  if (normalized.startsWith('claude')) return 'anthropic'
  return null
}

function buildRoutingConfigSummary(): RoutingConfigSummary {
  return {
    strategy: env.AI_ROUTER_STRATEGY,
    defaultModel: normalizeModelId(env.AI_DEFAULT_MODEL) || 'deepseek-chat',
    simpleTaskModel: normalizeModelId(env.AI_SIMPLE_TASK_MODEL || env.AI_DEFAULT_MODEL) || 'deepseek-chat',
    complexTaskModel: normalizeModelId(env.AI_COMPLEX_TASK_MODEL || env.AI_DEFAULT_MODEL) || 'deepseek-chat',
    ghostModel: normalizeModelId(env.AI_GHOST_MODEL || env.AI_SIMPLE_TASK_MODEL || env.AI_DEFAULT_MODEL) || 'deepseek-chat',
    inlineModel: normalizeModelId(env.AI_INLINE_MODEL || env.AI_SIMPLE_TASK_MODEL || env.AI_DEFAULT_MODEL) || 'deepseek-chat',
    fallbackModel: normalizeModelId(env.AI_FALLBACK_MODEL || env.AI_DEFAULT_MODEL) || 'deepseek-chat'
  }
}

export function getRoutingConfigSummary(): RoutingConfigSummary {
  return buildRoutingConfigSummary()
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal
  })
  const raw = await response.text()
  let data: any = {}
  if (raw) {
    try {
      data = JSON.parse(raw)
    } catch {
      data = { raw }
    }
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || raw || `HTTP ${response.status}`
    throw new Error(`AI provider request failed (${response.status}): ${String(message).slice(0, 300)}`)
  }
  return data
}

async function postStream(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...headers },
    body: JSON.stringify(body),
    signal
  })
  if (!response.ok || !response.body) {
    const raw = await response.text().catch(() => '')
    throw new Error(`AI provider stream failed (${response.status}): ${raw.slice(0, 300)}`)
  }
  return response.body
}

async function* iterateSseLines(body: NodeJS.ReadableStream | ReadableStream<Uint8Array>) {
  const reader = (body as ReadableStream<Uint8Array>).getReader
    ? (body as ReadableStream<Uint8Array>).getReader()
    : null
  if (reader) {
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (line.startsWith('data:')) yield line.slice(5).trim()
      }
    }
    if (buffer.startsWith('data:')) yield buffer.slice(5).trim()
  } else {
    let buffer = ''
    for await (const chunk of body as NodeJS.ReadableStream) {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (line.startsWith('data:')) yield line.slice(5).trim()
      }
    }
    if (buffer.startsWith('data:')) yield buffer.slice(5).trim()
  }
}

class DeepSeekProvider implements AiProvider {
  id: AiProviderId = 'deepseek'

  constructor(private fallbackKey?: string) {}

  private getKey(): string {
    const poolKey = acquireKey('deepseek')
    if (poolKey) return poolKey
    if (this.fallbackKey) return this.fallbackKey
    throw new Error('DeepSeek 服务暂时不可用（所有 Key 已达到速率限制），请稍后重试。')
  }

  async chat(messages: ChatMessage[], model = 'deepseek-chat'): Promise<string> {
    const baseUrl = env.AI_DEEPSEEK_BASE_URL.replace(/\/$/, '')
    const key = this.getKey()
    try {
      const data = await postJson(`${baseUrl}/chat/completions`, {
        authorization: `Bearer ${key}`
      }, {
        model,
        messages,
        temperature: 0.3,
        stream: false
      })
      reportKeySuccess('deepseek', key)
      return data?.choices?.[0]?.message?.content ?? ''
    } catch (err: any) {
      reportKeyFailure('deepseek', key, err?.message)
      throw err
    }
  }

  async *stream(messages: ChatMessage[], model = 'deepseek-chat', signal?: AbortSignal): AsyncIterable<ChatStreamChunk> {
    const baseUrl = env.AI_DEEPSEEK_BASE_URL.replace(/\/$/, '')
    const key = this.getKey()
    let streamSuccess = false
    try {
    const body = await postStream(`${baseUrl}/chat/completions`, {
      authorization: `Bearer ${key}`
    }, {
      model,
      messages,
      temperature: 0.3,
      stream: true
    }, signal)
    for await (const payload of iterateSseLines(body as any)) {
      if (!payload) continue
      if (payload === '[DONE]') {
        streamSuccess = true
        yield { delta: '', done: true }
        return
      }
      try {
        const parsed = JSON.parse(payload)
        const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? ''
        if (delta) yield { delta: String(delta), done: false }
        if (parsed?.choices?.[0]?.finish_reason) {
          streamSuccess = true
          yield { delta: '', done: true }
          return
        }
      } catch {
        // skip malformed
      }
    }
    streamSuccess = true
    yield { delta: '', done: true }
    } finally {
      if (streamSuccess) { reportKeySuccess('deepseek', key) }
      else { reportKeyFailure('deepseek', key, 'stream failed') }
    }
  }
}

class OpenAIProvider implements AiProvider {
  id: AiProviderId = 'openai'

  constructor(private apiKey: string) {}

  async chat(messages: ChatMessage[], model = 'gpt-4o-mini'): Promise<string> {
    const data = await postJson('https://api.openai.com/v1/chat/completions', {
      authorization: `Bearer ${this.apiKey}`
    }, {
      model,
      messages,
      temperature: 0.3,
      stream: false
    })
    return data?.choices?.[0]?.message?.content ?? ''
  }

  async *stream(messages: ChatMessage[], model = 'gpt-4o-mini', signal?: AbortSignal): AsyncIterable<ChatStreamChunk> {
    const body = await postStream('https://api.openai.com/v1/chat/completions', {
      authorization: `Bearer ${this.apiKey}`
    }, {
      model,
      messages,
      temperature: 0.3,
      stream: true
    }, signal)
    for await (const payload of iterateSseLines(body as any)) {
      if (!payload) continue
      if (payload === '[DONE]') {
        yield { delta: '', done: true }
        return
      }
      try {
        const parsed = JSON.parse(payload)
        const delta = parsed?.choices?.[0]?.delta?.content ?? ''
        if (delta) yield { delta: String(delta), done: false }
        if (parsed?.choices?.[0]?.finish_reason) {
          yield { delta: '', done: true }
          return
        }
      } catch {
        // skip malformed
      }
    }
    yield { delta: '', done: true }
  }
}

class AnthropicProvider implements AiProvider {
  id: AiProviderId = 'anthropic'

  constructor(private apiKey: string) {}

  async chat(messages: ChatMessage[], model = 'claude-sonnet-4-6'): Promise<string> {
    const system = messages.find((message) => message.role === 'system')?.content
    const rest = messages.filter((message) => message.role !== 'system')
    const data = await postJson('https://api.anthropic.com/v1/messages', {
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01'
    }, {
      model,
      max_tokens: 1024,
      system,
      messages: rest
    })
    return data?.content?.[0]?.text ?? ''
  }

  async *stream(messages: ChatMessage[], model = 'claude-sonnet-4-6', signal?: AbortSignal): AsyncIterable<ChatStreamChunk> {
    const system = messages.find((message) => message.role === 'system')?.content
    const rest = messages.filter((message) => message.role !== 'system')
    const body = await postStream('https://api.anthropic.com/v1/messages', {
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01'
    }, {
      model,
      max_tokens: 1024,
      system,
      messages: rest,
      stream: true
    }, signal)
    for await (const payload of iterateSseLines(body as any)) {
      if (!payload) continue
      try {
        const parsed = JSON.parse(payload)
        if (parsed?.type === 'content_block_delta' && parsed?.delta?.type === 'text_delta') {
          const delta = String(parsed.delta.text || '')
          if (delta) yield { delta, done: false }
        }
        if (parsed?.type === 'message_stop') {
          yield { delta: '', done: true }
          return
        }
      } catch {
        // skip
      }
    }
    yield { delta: '', done: true }
  }
}

class KimiProvider implements AiProvider {
  id: AiProviderId = 'kimi'

  constructor(private fallbackKey?: string) {}

  private getKey(): string {
    const poolKey = acquireKey('kimi')
    if (poolKey) return poolKey
    if (this.fallbackKey) return this.fallbackKey
    throw new Error('Kimi 服务暂时不可用（所有 Key 已达到速率限制），请稍后重试。')
  }

  async chat(messages: ChatMessage[], model = 'kimi-k2.6'): Promise<string> {
    const baseUrl = env.AI_KIMI_BASE_URL.replace(/\/$/, '')
    const key = this.getKey()
    try {
      const data = await postJson(`${baseUrl}/chat/completions`, {
        authorization: `Bearer ${key}`
      }, {
        model,
        messages,
        temperature: 0.3,
        stream: false
      })
      reportKeySuccess('kimi', key)
      return data?.choices?.[0]?.message?.content ?? ''
    } catch (err: any) {
      reportKeyFailure('kimi', key, err?.message)
      throw err
    }
  }

  async *stream(messages: ChatMessage[], model = 'kimi-k2.6', signal?: AbortSignal): AsyncIterable<ChatStreamChunk> {
    const baseUrl = env.AI_KIMI_BASE_URL.replace(/\/$/, '')
    const key = this.getKey()
    let streamSuccess = false
    try {
    const body = await postStream(`${baseUrl}/chat/completions`, {
      authorization: `Bearer ${key}`
    }, {
      model,
      messages,
      temperature: 0.3,
      stream: true
    }, signal)
    for await (const payload of iterateSseLines(body as any)) {
      if (!payload) continue
      if (payload === '[DONE]') {
        streamSuccess = true
        yield { delta: '', done: true }
        return
      }
      try {
        const parsed = JSON.parse(payload)
        const delta = parsed?.choices?.[0]?.delta?.content ?? parsed?.choices?.[0]?.message?.content ?? ''
        if (delta) yield { delta: String(delta), done: false }
        if (parsed?.choices?.[0]?.finish_reason) {
          streamSuccess = true
          yield { delta: '', done: true }
          return
        }
      } catch {
        // skip malformed
      }
    }
    streamSuccess = true
    yield { delta: '', done: true }
    } finally {
      if (streamSuccess) { reportKeySuccess('kimi', key) }
      else { reportKeyFailure('kimi', key, 'stream failed') }
    }
  }
}

class MockProvider implements AiProvider {
  id: AiProviderId = 'mock'

  async chat(messages: ChatMessage[]): Promise<string> {
    return buildMockReply(messages)
  }

  async *stream(messages: ChatMessage[], _model: string, signal?: AbortSignal): AsyncIterable<ChatStreamChunk> {
    const text = buildMockReply(messages)
    const chunkSize = 8
    for (let index = 0; index < text.length; index += chunkSize) {
      if (signal?.aborted) return
      yield { delta: text.slice(index, index + chunkSize), done: false }
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    yield { delta: '', done: true }
  }
}

function buildMockReply(messages: ChatMessage[]): string {
  const last = messages[messages.length - 1]?.content || ''
  if (/续写|补全|继续|整理|改写/.test(last)) {
    return '（模拟回复）这是一个占位续写结果，用于本地开发与兜底。'
  }
  return '（模拟回复）当前未命中真实提供方，已返回安全占位内容：' + last.slice(0, 60)
}

const providers: Partial<Record<AiProviderId, AiProvider>> = {}
// Key Pool 模式：支持多 Key 轮询，向下兼容单 Key
if (hasAvailableCapacity('deepseek') || env.AI_DEEPSEEK_KEY) {
  providers.deepseek = new DeepSeekProvider(env.AI_DEEPSEEK_KEY)
}
if (hasAvailableCapacity('kimi') || env.AI_KIMI_KEY) {
  providers.kimi = new KimiProvider(env.AI_KIMI_KEY)
}
if (env.AI_OPENAI_KEY) providers.openai = new OpenAIProvider(env.AI_OPENAI_KEY)
if (env.AI_ANTHROPIC_KEY) providers.anthropic = new AnthropicProvider(env.AI_ANTHROPIC_KEY)
providers.mock = new MockProvider()

function enabledProviderIds(): AiProviderId[] {
  return (['deepseek', 'kimi', 'openai', 'anthropic', 'mock'] as AiProviderId[]).filter((id) => Boolean(providers[id]))
}

export function listAvailableModels(): AvailableModel[] {
  const items: AvailableModel[] = []

  if (providers.deepseek) {
    items.push({
      id: 'deepseek-chat',
      label: 'DeepSeek Chat (V3)',
      provider: 'deepseek',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'ghost', 'inline', 'router'],
      description: '适合作为当前默认模型，成本低，延迟稳定。'
    })
    items.push({
      id: 'deepseek-reasoner',
      label: 'DeepSeek Reasoner (R1)',
      provider: 'deepseek',
      enabled: true,
      kind: 'reasoning',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '适合复杂推理、结构化分析和多步骤任务。'
    })
    items.push({
      id: 'deepseek-v4-pro',
      label: 'DeepSeek V4 Pro',
      provider: 'deepseek',
      enabled: true,
      kind: 'reasoning',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '最新旗舰模型，1M上下文，384K输出，支持思考模式和工具调用。'
    })
    items.push({
      id: 'deepseek-v4-flash',
      label: 'DeepSeek V4 Flash',
      provider: 'deepseek',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'ghost', 'inline', 'router'],
      description: '高性价比旗舰，1M上下文，极低输入成本，适合大规模调用。'
    })
  }

  if (providers.kimi) {
    items.push({
      id: 'kimi-k2.6',
      label: 'Kimi K2.6',
      provider: 'kimi',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '最新旗舰多模态模型，支持文本/图片/视频理解，256K上下文。'
    })
    items.push({
      id: 'kimi-k2.5',
      label: 'Kimi K2.5',
      provider: 'kimi',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'inline'],
      description: '多模态模型，支持思考模式和网页搜索，性价比高。'
    })
    items.push({
      id: 'kimi-k2-0905-preview',
      label: 'Kimi K2',
      provider: 'kimi',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'inline', 'router'],
      description: 'Agent编码增强模型，适合工具调用和复杂任务。'
    })
    items.push({
      id: 'kimi-k2-thinking',
      label: 'Kimi K2 Thinking',
      provider: 'kimi',
      enabled: true,
      kind: 'reasoning',
      recommendedFor: ['chat', 'router'],
      description: '深度推理模型，适合数学、逻辑和复杂分析任务。'
    })
  }

  if (providers.openai) {
    items.push({
      id: 'gpt-4.1',
      label: 'GPT-4.1',
      provider: 'openai',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '适合高质量生成与复杂通用对话。'
    })
    items.push({
      id: 'gpt-4o-mini',
      label: 'GPT-4o Mini',
      provider: 'openai',
      enabled: true,
      kind: 'small',
      recommendedFor: ['ghost', 'chat', 'inline'],
      description: '适合低成本轻任务与快速响应。'
    })
  }

  if (providers.anthropic) {
    items.push({
      id: 'claude-3-5-sonnet-latest',
      label: 'Claude 3.5 Sonnet',
      provider: 'anthropic',
      enabled: true,
      kind: 'chat',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '适合长文本理解、写作和复杂问答。'
    })
    items.push({
      id: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      provider: 'anthropic',
      enabled: true,
      kind: 'reasoning',
      recommendedFor: ['chat', 'inline', 'router'],
      description: '适合作为复杂任务的高精度备用模型。'
    })
  }

  items.push({
    id: 'mock-default',
    label: 'Mock Fallback',
    provider: 'mock',
    enabled: true,
    kind: 'fallback',
    recommendedFor: ['chat', 'ghost', 'inline', 'router'],
    description: '当未配置真实模型时启用的占位回退。'
  })

  return items
}

function chooseSceneDefault(config: RoutingConfigSummary, scene: AiScene, complexity: TaskComplexity): string {
  if (scene === 'ghost') return config.ghostModel
  if (scene === 'inline') return complexity === 'complex' ? config.complexTaskModel : config.inlineModel
  if (scene === 'router') return config.simpleTaskModel
  return complexity === 'complex' ? config.complexTaskModel : config.simpleTaskModel
}

function firstEnabledRealProvider(enabled: AiProviderId[]): AiProviderId | null {
  return enabled.find((id) => id !== 'mock') || null
}

function firstEnabledModelForProvider(providerId: AiProviderId): string {
  const model = listAvailableModels().find((item) => item.provider === providerId && item.enabled)
  return model?.id || 'mock-default'
}

export function resolveModelRoute(input: ResolveRouteInput = {}): RouteResolution {
  const scene = input.scene || 'chat'
  const enabled = input.enabledProviders || enabledProviderIds()
  const defaultConfig = buildRoutingConfigSummary()
  const config: RoutingConfigSummary = {
    ...defaultConfig,
    ...(input.config || {})
  }
  const complexity = inferTaskComplexity(input.taskInput || '', scene)
  const hintModel = normalizeModelId(input.modelHint)
  const hintProvider = providerForModel(hintModel)

  if (hintModel && hintProvider && enabled.includes(hintProvider)) {
    return {
      providerId: hintProvider,
      model: hintModel,
      label: hintModel,
      scene,
      complexity,
      source: 'hint',
      reason: '命中显式模型选择，优先按前端传入模型执行。'
    }
  }

  const sceneDefaultModel = normalizeModelId(chooseSceneDefault(config, scene, complexity))
  const sceneDefaultProvider = providerForModel(sceneDefaultModel)
  if (sceneDefaultModel && sceneDefaultProvider && enabled.includes(sceneDefaultProvider)) {
    return {
      providerId: sceneDefaultProvider,
      model: sceneDefaultModel,
      label: sceneDefaultModel,
      scene,
      complexity,
      source: 'scene-default',
      reason: config.strategy === 'custom'
        ? '当前已预留自定义路由策略入口，但尚未接入外部路由服务，先按场景默认模型执行。'
        : '按场景默认模型执行，便于后续替换为自有路由模型。'
    }
  }

  const preferredProvider = firstEnabledRealProvider(enabled) || 'mock'
  return {
    providerId: preferredProvider,
    model: preferredProvider === 'mock' ? 'mock-default' : firstEnabledModelForProvider(preferredProvider),
    label: preferredProvider === 'mock' ? 'mock-default' : firstEnabledModelForProvider(preferredProvider),
    scene,
    complexity,
    source: 'fallback',
    reason: hintModel
      ? `请求模型 ${hintModel} 当前不可用，已回退到可用模型。`
      : '未命中可用的场景默认模型，已自动回退到当前启用模型。'
  }
}

export function recommendRouteForTask(prompt: string, scene: AiScene = 'chat') {
  return resolveModelRoute({ scene, taskInput: prompt })
}

async function callProvider(route: RouteResolution, messages: ChatMessage[]): Promise<string> {
  const provider = providers[route.providerId]
  if (!provider) {
    throw new Error(`AI provider not configured: ${route.providerId}`)
  }
  const text = await provider.chat(messages, route.model)
  return String(text || '').trim()
}

export async function routeChatResult(messages: ChatMessage[], modelHint?: string, scene: AiScene = 'chat'): Promise<ChatRouteResult> {
  const taskInput = messages.map((message) => message.content).join('\n')
  const route = resolveModelRoute({ scene, modelHint, taskInput })
  const text = await callProvider(route, messages)
  return { text, route }
}

export interface StreamedChatResult {
  route: RouteResolution
  text: string
  chunks: AsyncIterable<ChatStreamChunk>
}

export function routeChatStream(
  messages: ChatMessage[],
  modelHint?: string,
  scene: AiScene = 'chat',
  signal?: AbortSignal
): { route: RouteResolution; iterator: AsyncIterable<ChatStreamChunk>; getText: () => string } {
  const taskInput = messages.map((message) => message.content).join('\n')
  const route = resolveModelRoute({ scene, modelHint, taskInput })
  const provider = providers[route.providerId]
  if (!provider) {
    throw new Error(`AI provider not configured: ${route.providerId}`)
  }

  let full = ''

  async function* iterate(): AsyncIterable<ChatStreamChunk> {
    if (provider && typeof provider.stream === 'function') {
      for await (const chunk of provider.stream(messages, route.model, signal)) {
        if (chunk.delta) full += chunk.delta
        yield chunk
        if (chunk.done) return
      }
      return
    }
    const text = await callProvider(route, messages)
    full = text
    const chunkSize = 16
    for (let index = 0; index < text.length; index += chunkSize) {
      if (signal?.aborted) return
      yield { delta: text.slice(index, index + chunkSize), done: false }
      await new Promise((resolve) => setTimeout(resolve, 16))
    }
    yield { delta: '', done: true }
  }

  return { route, iterator: iterate(), getText: () => full }
}

export async function routeChat(messages: ChatMessage[], modelHint?: string, scene: AiScene = 'chat'): Promise<string> {
  const result = await routeChatResult(messages, modelHint, scene)
  return result.text
}

export async function routeGhostResult(prefix: string, suffix: string): Promise<GhostRouteResult> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: '你是一个中文/英文写作助手。只输出最多 20 个字的高质量续写，避免重复用户已写内容，不要解释，不要带引号。'
    },
    {
      role: 'user',
      content: `续写下面的文本，让语言自然连贯：\n\n【上文】${prefix}\n【光标位置】▌\n【下文】${suffix.slice(0, 200)}\n\n请直接输出紧接在光标后的 1 句话：`
    }
  ]
  const route = resolveModelRoute({ scene: 'ghost', taskInput: `${prefix}\n${suffix}` })
  try {
    const reply = await callProvider(route, messages)
    return {
      text: reply.replace(/^["'“”「『]+|["'“”」』]+$/g, '').slice(0, 40),
      route
    }
  } catch {
    return { text: '', route }
  }
}

export async function routeGhost(prefix: string, suffix: string): Promise<string> {
  const result = await routeGhostResult(prefix, suffix)
  return result.text
}
