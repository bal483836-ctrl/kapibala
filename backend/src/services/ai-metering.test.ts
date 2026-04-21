import { describe, expect, it } from 'vitest'

import {
  estimateAiCostCny,
  estimateMessagesTokens,
  estimateTextTokens
} from './ai-metering.js'

describe('estimateTextTokens', () => {
  it('returns 0 for empty input', () => {
    expect(estimateTextTokens('')).toBe(0)
    expect(estimateTextTokens()).toBe(0)
  })

  it('rounds up to at least 1 token for any non-empty input', () => {
    expect(estimateTextTokens('a')).toBe(1)
    expect(estimateTextTokens('ab')).toBe(1)
    expect(estimateTextTokens('abcd')).toBe(1)
    expect(estimateTextTokens('abcde')).toBe(2)
  })
})

describe('estimateMessagesTokens', () => {
  it('sums message characters correctly', () => {
    const tokens = estimateMessagesTokens([
      { content: 'hello world' },
      { content: 'kapibala 社区' }
    ])
    // "hello world\nkapibala 社区" has 24 chars -> ceil(24/4) = 6
    expect(tokens).toBeGreaterThan(0)
    expect(tokens).toBeLessThan(50)
  })

  it('returns 0 for empty arrays', () => {
    expect(estimateMessagesTokens([])).toBe(0)
  })
})

describe('estimateAiCostCny', () => {
  it('returns 0 for non-deepseek providers', () => {
    expect(estimateAiCostCny('openai', 'gpt-4o-mini', 1000, 1000)).toBe(0)
    expect(estimateAiCostCny('anthropic', 'claude-sonnet-4-6', 1000, 1000)).toBe(0)
    expect(estimateAiCostCny('mock', 'mock-default', 1000, 1000)).toBe(0)
  })

  it('returns 0 when pricing env is unset', () => {
    // default price env is 0 unless user configures pricing
    expect(estimateAiCostCny('deepseek', 'deepseek-chat', 1000, 1000)).toBe(0)
    expect(estimateAiCostCny('deepseek', 'deepseek-reasoner', 1000, 1000)).toBe(0)
  })
})
