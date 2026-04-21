import { describe, expect, it } from 'vitest'

import { authConfig, publicUser } from './auth.js'

describe('auth service helpers', () => {
  it('publicUser should normalize optional fields and lowercase role', () => {
    const result = publicUser({
      id: 'user_1',
      username: 'kapibala',
      nickname: 'Kapibala',
      email: 'kapibala@example.com',
      phone: null,
      avatar: null,
      bio: 'bio',
      headline: null,
      website: null,
      github: null,
      location: null,
      avatarColor: null,
      tags: ['ai', 'community'],
      level: 3,
      points: 120,
      role: 'ADMIN',
      createdAt: new Date('2026-04-20T00:00:00.000Z')
    })

    expect(result).toMatchObject({
      id: 'user_1',
      username: 'kapibala',
      nickname: 'Kapibala',
      email: 'kapibala@example.com',
      phone: null,
      avatar: null,
      bio: 'bio',
      tags: ['ai', 'community'],
      level: 3,
      points: 120,
      role: 'admin'
    })
    expect(result.headline).toBeUndefined()
    expect(result.website).toBeUndefined()
    expect(result.github).toBeUndefined()
    expect(result.location).toBeUndefined()
    expect(result.avatarColor).toBeUndefined()
  })

  it('authConfig should expose access and refresh token lifetimes', () => {
    const config = authConfig()

    expect(config.accessExpires).toBeTruthy()
    expect(config.refreshExpires).toBeTruthy()
    expect(typeof config.accessExpires).toBe('string')
    expect(typeof config.refreshExpires).toBe('string')
  })
})
