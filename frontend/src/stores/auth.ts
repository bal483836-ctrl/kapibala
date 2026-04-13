import { defineStore } from 'pinia'
import { AuthApi } from '@/api/endpoints'
import type { UserProfile, AuthLoginPayload } from '@/types'

interface State {
  user: UserProfile | null
  accessToken: string | null
}

export const useAuthStore = defineStore('auth', {
  state: (): State => ({
    user: null,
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
      } catch {
        this.accessToken = null
        localStorage.removeItem('kapibala.accessToken')
      }
    },
    async login(payload: AuthLoginPayload) {
      const resp = await AuthApi.login(payload)
      this.accessToken = resp.accessToken
      this.user = resp.user
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
    },
    async register(payload: import('@/types').AuthRegisterPayload) {
      const resp = await AuthApi.register(payload)
      this.accessToken = resp.accessToken
      this.user = resp.user
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
    },
    async logout() {
      try { await AuthApi.logout() } catch { /* noop */ }
      this.accessToken = null
      this.user = null
      localStorage.removeItem('kapibala.accessToken')
    }
  }
})
