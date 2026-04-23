import { describe, expect, it } from 'vitest'

import { IdeaCommentsQuerySchema } from './resources.js'

describe('IdeaCommentsQuerySchema', () => {
  it('applies sensible defaults when no params provided', () => {
    const parsed = IdeaCommentsQuerySchema.parse({})
    expect(parsed.page).toBe(1)
    expect(parsed.pageSize).toBe(50)
    expect(parsed.repliesPerComment).toBe(20)
  })

  it('coerces numeric strings from query params', () => {
    const parsed = IdeaCommentsQuerySchema.parse({ page: '3', pageSize: '10', repliesPerComment: '5' })
    expect(parsed.page).toBe(3)
    expect(parsed.pageSize).toBe(10)
    expect(parsed.repliesPerComment).toBe(5)
  })

  it('caps pageSize at 100 to prevent loading unbounded rows', () => {
    expect(() => IdeaCommentsQuerySchema.parse({ pageSize: '999' })).toThrow()
  })

  it('caps repliesPerComment at 50', () => {
    expect(() => IdeaCommentsQuerySchema.parse({ repliesPerComment: '200' })).toThrow()
  })

  it('rejects zero or negative page', () => {
    expect(() => IdeaCommentsQuerySchema.parse({ page: '0' })).toThrow()
    expect(() => IdeaCommentsQuerySchema.parse({ page: '-1' })).toThrow()
  })
})
