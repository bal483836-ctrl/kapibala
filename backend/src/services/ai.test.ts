import { describe, expect, it } from 'vitest'

import {
  inferTaskComplexity,
  listAvailableModels,
  normalizeModelId,
  recommendRouteForTask,
  resolveModelRoute,
  routeChatResult,
  routeChatStream
} from './ai.js'

describe('normalizeModelId', () => {
  it('maps alias variants onto canonical ids', () => {
    expect(normalizeModelId('DeepSeek V3')).toBe('deepseek-chat')
    expect(normalizeModelId('deepseek-v3')).toBe('deepseek-chat')
    expect(normalizeModelId('GPT 4o Mini')).toBe('gpt-4o-mini')
    expect(normalizeModelId('claude 3.5')).toBe('claude-3-5-sonnet-latest')
    expect(normalizeModelId('unknown model')).toBe('unknown-model')
    expect(normalizeModelId('')).toBe('')
    expect(normalizeModelId(undefined)).toBe('')
  })
})

describe('inferTaskComplexity', () => {
  it('treats ghost scenes as simple', () => {
    expect(inferTaskComplexity('任何复杂的架构问题', 'ghost')).toBe('simple')
  })

  it('detects long content as complex', () => {
    const long = 'a'.repeat(1000)
    expect(inferTaskComplexity(long, 'chat')).toBe('complex')
  })

  it('detects complex keywords', () => {
    expect(inferTaskComplexity('请分析支付架构的并发隐患', 'chat')).toBe('complex')
    expect(inferTaskComplexity('请帮我写一个简短欢迎语', 'chat')).toBe('simple')
  })

  it('returns simple for empty input', () => {
    expect(inferTaskComplexity('', 'chat')).toBe('simple')
  })
})

describe('resolveModelRoute', () => {
  it('falls back to mock when no real provider is configured', () => {
    const route = resolveModelRoute({ scene: 'chat', enabledProviders: ['mock'] })
    expect(route.providerId).toBe('mock')
    expect(route.model).toBe('mock-default')
    expect(['fallback', 'scene-default']).toContain(route.source)
  })

  it('honors explicit model hint when the provider is enabled', () => {
    const route = resolveModelRoute({
      scene: 'chat',
      modelHint: 'gpt-4o-mini',
      enabledProviders: ['openai', 'mock']
    })
    expect(route.providerId).toBe('openai')
    expect(route.model).toBe('gpt-4o-mini')
    expect(route.source).toBe('hint')
  })

  it('routes ghost scenes to the configured ghost model when available', () => {
    const route = resolveModelRoute({
      scene: 'ghost',
      enabledProviders: ['deepseek', 'mock'],
      config: { ghostModel: 'deepseek-chat' }
    })
    expect(route.providerId).toBe('deepseek')
    expect(route.scene).toBe('ghost')
  })

  it('rewrites unknown hints to the best available provider', () => {
    const route = resolveModelRoute({
      scene: 'chat',
      modelHint: 'totally-fake-model-9000',
      enabledProviders: ['mock']
    })
    expect(route.providerId).toBe('mock')
    expect(route.source).toMatch(/fallback|scene-default/)
  })
})

describe('recommendRouteForTask', () => {
  it('returns a deterministic route for the given scene', () => {
    const route = recommendRouteForTask('解释 Transformer 中的自注意力', 'chat')
    expect(route.scene).toBe('chat')
    expect(route.model).toBeTruthy()
  })
})

describe('listAvailableModels', () => {
  it('always exposes the mock fallback', () => {
    const items = listAvailableModels()
    expect(items.some((item) => item.provider === 'mock')).toBe(true)
  })
})

describe('routeChatResult with mock provider', () => {
  it('returns non-empty text through the mock fallback', async () => {
    const { text, route } = await routeChatResult([
      { role: 'user', content: 'hello kapibala' }
    ], 'mock-default', 'chat')
    expect(route.providerId).toBe('mock')
    expect(text.length).toBeGreaterThan(0)
  })
})

describe('routeChatStream with mock provider', () => {
  it('yields deltas and finishes with done=true', async () => {
    const { iterator, getText, route } = routeChatStream(
      [{ role: 'user', content: '你好，请续写：今天天气' }],
      'mock-default',
      'chat'
    )
    expect(route.providerId).toBe('mock')

    let sawDone = false
    let accumulated = ''
    for await (const chunk of iterator) {
      accumulated += chunk.delta
      if (chunk.done) {
        sawDone = true
        break
      }
    }

    expect(sawDone).toBe(true)
    expect(accumulated.length).toBeGreaterThan(0)
    expect(getText()).toBe(accumulated)
  })
})
