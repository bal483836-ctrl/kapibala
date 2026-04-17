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
    async restoreSession() {
      if (!this.accessToken) return
      try {
        this.user = await AuthApi.me()
        // 成功后缓存用户数据
        localStorage.setItem('kapibala.user', JSON.stringify(this.user))
      } catch {
        // 如果已有缓存用户数据，保留（离线/后端未启动时仍可使用）
        if (!this.user) {
          this.accessToken = null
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
      const user = await AuthApi.me()
      this.user = user
      localStorage.setItem('kapibala.user', JSON.stringify(user))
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
