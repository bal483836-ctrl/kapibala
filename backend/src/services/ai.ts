import { request } from 'undici'
import { env } from '../config/index.js'

type ChatMessage = { role: 'user' | 'assistant' | 'system'; content: string }

interface AiProvider {
  id: string
  chat(messages: ChatMessage[], model?: string): Promise<string>
  stream?(messages: ChatMessage[], onChunk: (c: string) => void, model?: string): Promise<void>
}

class DeepSeekProvider implements AiProvider {
  id = 'deepseek'
  constructor(private apiKey: string) {}
  async chat(messages: ChatMessage[], model = 'deepseek-chat'): Promise<string> {
    const r = await request('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model, messages, temperature: 0.3, stream: false })
    })
    const data = await r.body.json() as any
    return data.choices?.[0]?.message?.content ?? ''
  }
}

class OpenAIProvider implements AiProvider {
  id = 'openai'
  constructor(private apiKey: string) {}
  async chat(messages: ChatMessage[], model = 'gpt-4o-mini'): Promise<string> {
    const r = await request('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model, messages, temperature: 0.3, stream: false })
    })
    const data = await r.body.json() as any
    return data.choices?.[0]?.message?.content ?? ''
  }
}

class AnthropicProvider implements AiProvider {
  id = 'anthropic'
  constructor(private apiKey: string) {}
  async chat(messages: ChatMessage[], model = 'claude-sonnet-4-6'): Promise<string> {
    const system = messages.find((m) => m.role === 'system')?.content
    const rest = messages.filter((m) => m.role !== 'system')
    const r = await request('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 1024, system, messages: rest })
    })
    const data = await r.body.json() as any
    return data.content?.[0]?.text ?? ''
  }
}

// Deterministic mock provider — always available, used for development and
// as a graceful fallback when no API keys are configured.
class MockProvider implements AiProvider {
  id = 'mock'
  async chat(messages: ChatMessage[]): Promise<string> {
    const last = messages[messages.length - 1]?.content || ''
    if (/^写.*帮我/.test(last) || /续写|补全|继续/.test(last)) {
      return '（模拟回复）好的，这是一个基于关键词的占位回答。正式版本请配置 DEEPSEEK / OPENAI / ANTHROPIC 密钥。'
    }
    return '（模拟回复）AI 路由默认返回。检测到关键词：' + last.slice(0, 60)
  }
}

const providers: Record<string, AiProvider> = {}
if (env.AI_DEEPSEEK_KEY) providers.deepseek = new DeepSeekProvider(env.AI_DEEPSEEK_KEY)
if (env.AI_OPENAI_KEY) providers.openai = new OpenAIProvider(env.AI_OPENAI_KEY)
if (env.AI_ANTHROPIC_KEY) providers.anthropic = new AnthropicProvider(env.AI_ANTHROPIC_KEY)
providers.mock = new MockProvider()

/**
 * Route a chat request to the appropriate provider according to the model id.
 * Unknown models fall back to the default model configured in env, or to the
 * mock provider when no real keys are available.
 */
export async function routeChat(messages: ChatMessage[], modelHint?: string): Promise<string> {
  const model = (modelHint || env.AI_DEFAULT_MODEL).toLowerCase()
  const providerId =
    model.startsWith('deepseek') && providers.deepseek ? 'deepseek' :
    (model.startsWith('gpt') || model.startsWith('openai') || model.startsWith('o')) && providers.openai ? 'openai' :
    model.startsWith('claude') && providers.anthropic ? 'anthropic' :
    providers.deepseek ? 'deepseek' :
    providers.openai ? 'openai' :
    providers.anthropic ? 'anthropic' :
    'mock'
  return providers[providerId].chat(messages, modelHint)
}

/** Lightweight ghost-text completion used by the notes editor. */
export async function routeGhost(prefix: string, suffix: string): Promise<string> {
  const messages: ChatMessage[] = [
    { role: 'system', content: '你是一个中文/英文写作助手。只输出最多 20 个字的高质量续写，避免重复用户已写内容，不要解释，不要带引号。' },
    { role: 'user', content: `续写下面的文本，让语言自然连贯：\n\n【上文】${prefix}\n【光标位置】▌\n【下文】${suffix.slice(0, 200)}\n\n请直接输出紧接在光标后的 1 句话：` }
  ]
  try {
    const reply = await routeChat(messages)
    return reply.replace(/^["'"「『]+|["'"」』]+$/g, '').slice(0, 40)
  } catch {
    return ''
  }
}
