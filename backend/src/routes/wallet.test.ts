import { describe, expect, it } from 'vitest'

import { RewardBodySchema } from './wallet.js'

describe('RewardBodySchema', () => {
  it('accepts a points-only reward', () => {
    const parsed = RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1', points: 10 })
    expect(parsed.points).toBe(10)
    expect(parsed.amount).toBe(0)
  })

  it('accepts a cash-only reward', () => {
    const parsed = RewardBodySchema.parse({ targetType: 'idea', targetId: 'idea_1', amount: 5 })
    expect(parsed.amount).toBe(5)
    expect(parsed.points).toBe(0)
  })

  it('rejects an empty reward (no points, no amount)', () => {
    expect(() => RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1' })).toThrow()
  })

  it('rejects unsupported target types', () => {
    expect(() =>
      RewardBodySchema.parse({ targetType: 'note', targetId: 'note_1', points: 1 })
    ).toThrow()
  })

  it('caps points and amount at 100000', () => {
    expect(() =>
      RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1', points: 1_000_000 })
    ).toThrow()
    expect(() =>
      RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1', amount: 1_000_000 })
    ).toThrow()
  })

  it('rejects negative values', () => {
    expect(() =>
      RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1', points: -1 })
    ).toThrow()
    expect(() =>
      RewardBodySchema.parse({ targetType: 'post', targetId: 'post_1', amount: -1 })
    ).toThrow()
  })

  it('limits message length to 120 chars', () => {
    expect(() =>
      RewardBodySchema.parse({
        targetType: 'post',
        targetId: 'post_1',
        points: 1,
        message: 'a'.repeat(121)
      })
    ).toThrow()
  })
})
