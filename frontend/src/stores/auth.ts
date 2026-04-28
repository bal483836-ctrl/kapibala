import { defineStore } from 'pinia'
import { AuthApi } from '@/api/endpoints'
import type { UserProfile, AuthLoginPayload } from '@/types'

interface State {
  user: UserProfile | null
  accessToken: string | null
}

export const useAuthStore = defineStore('auth', {
  state: (): State => ({
    user: (() => {
      // 初始化时尝试从 localStorage 恢复用户数据
      const cached = localStorage.getItem('kapibala.user')
      if (cached) {
        try { return JSON.parse(cached) as UserProfile } catch { /* noop */ }
      }
      return null
    })(),
    accessToken: localStorage.getItem('kapibala.accessToken')
  }),
  getters: {
    isLoggedIn: (s) => !!s.accessToken && !!s.user
  },
  actions: {
    async refreshAccessToken() {
      const resp = await AuthApi.refresh()
      this.accessToken = resp.accessToken
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
      return resp.accessToken
    },
    async restoreSession() {
      try {
        if (!this.accessToken) {
          await this.refreshAccessToken()
        }
        const fresh = await AuthApi.me()
        // 只合并服务端返回的非 undefined 字段，避免覆盖本地已有的 coverImage 等字段
        const patch = Object.fromEntries(Object.entries(fresh).filter(([, v]) => v !== undefined))
        this.user = { ...(this.user || {}), ...patch } as UserProfile
        localStorage.setItem('kapibala.user', JSON.stringify(this.user))
      } catch {
        try {
          await this.refreshAccessToken()
          const fresh = await AuthApi.me()
          const patch = Object.fromEntries(Object.entries(fresh).filter(([, v]) => v !== undefined))
          this.user = { ...(this.user || {}), ...patch } as UserProfile
          localStorage.setItem('kapibala.user', JSON.stringify(this.user))
        } catch {
          this.accessToken = null
          this.user = null
          localStorage.removeItem('kapibala.accessToken')
          localStorage.removeItem('kapibala.user')
        }
      }
    },
    async login(payload: AuthLoginPayload) {
      const resp = await AuthApi.login(payload)
      this.accessToken = resp.accessToken
      this.user = resp.user
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
      localStorage.setItem('kapibala.user', JSON.stringify(resp.user))
    },
    async register(payload: import('@/types').AuthRegisterPayload) {
      const resp = await AuthApi.register(payload)
      this.accessToken = resp.accessToken
      this.user = resp.user
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
      localStorage.setItem('kapibala.user', JSON.stringify(resp.user))
    },
    // OAuth callback 使用：先设置 token，再获取用户信息
    setToken(token: string) {
      this.accessToken = token
      localStorage.setItem('kapibala.accessToken', token)
    },
    async fetchMe() {
      const fresh = await AuthApi.me()
      // 只合并非 undefined 字段，避免覆盖本地已有的 coverImage 等字段
      const patch = Object.fromEntries(Object.entries(fresh).filter(([, v]) => v !== undefined))
      this.user = { ...(this.user || {}), ...patch } as UserProfile
      localStorage.setItem('kapibala.user', JSON.stringify(this.user))
    },
    async logout() {
      try { await AuthApi.logout() } catch { /* noop */ }
      this.accessToken = null
      this.user = null
      localStorage.removeItem('kapibala.accessToken')
      localStorage.removeItem('kapibala.user')
    }
  }
})
