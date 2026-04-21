import { describe, expect, it } from 'vitest'

import { fallbackBranchPlan, fallbackTrackPlan, parseJsonBlock } from './learn.js'

describe('parseJsonBlock', () => {
  it('parses a fenced JSON block', () => {
    const raw = '这里是解释\n```json\n{"title":"t","nodes":[{"title":"a"}]}\n```\n尾注'
    const parsed = parseJsonBlock<{ title: string; nodes: Array<{ title: string }> }>(raw)
    expect(parsed?.title).toBe('t')
    expect(parsed?.nodes[0].title).toBe('a')
  })

  it('parses unfenced JSON object inside prose', () => {
    const raw = '请看下列结构 {"title":"Kapibala","nodes":[{"title":"x"}]} 结束'
    const parsed = parseJsonBlock<{ title: string }>(raw)
    expect(parsed?.title).toBe('Kapibala')
  })

  it('returns null for non-json content', () => {
    expect(parseJsonBlock('只是一段普通文字')).toBeNull()
  })

  it('survives malformed JSON fences', () => {
    const raw = '```json\n{"title": "t",\n```'
    // starts with `{` and may still contain parseable substring, or may return null
    const parsed = parseJsonBlock<{ title: string }>(raw)
    expect(parsed === null || typeof parsed.title === 'string').toBe(true)
  })
})

describe('fallbackTrackPlan', () => {
  it('returns a 5-node plan with a sensible title', () => {
    const plan = fallbackTrackPlan('RAG 系统落地')
    expect(plan.nodes.length).toBe(5)
    expect(plan.title.length).toBeGreaterThan(0)
    expect(plan.nodes[0].title.length).toBeGreaterThan(0)
  })

  it('truncates long prompts in the title', () => {
    const longPrompt = 'a'.repeat(200)
    const plan = fallbackTrackPlan(longPrompt)
    expect(plan.title.length).toBeLessThanOrEqual(40)
  })
})

describe('fallbackBranchPlan', () => {
  it('produces 2 branches for a given node', () => {
    const branches = fallbackBranchPlan('预训练与微调')
    expect(branches.length).toBe(2)
    expect(branches[0].title).toContain('预训练与微调')
  })

  it('uses the custom prompt when provided', () => {
    const branches = fallbackBranchPlan('推理优化', 'KV Cache 压缩')
    expect(branches.some((branch) => branch.description.includes('KV Cache 压缩'))).toBe(true)
  })
})
