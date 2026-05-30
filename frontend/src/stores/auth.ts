import { defineStore } from 'pinia'
import { AuthApi } from '@/api/endpoints'
import type { UserProfile, AuthLoginPayload } from '@/types'

interface State {
  user: UserProfile | null
  accessToken: string | null
}

// 中文：认证 Store。管理当前登录用户、访问令牌的持久化与会话恢复、登录注册登出等流程。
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
    // 中文摘要：调用 refresh 接口换取新的 access token 并写入本地存储
    async refreshAccessToken() {
      const resp = await AuthApi.refresh()
      this.accessToken = resp.accessToken
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
      return resp.accessToken
    },
    // 中文摘要：应用启动时尝试恢复会话，失败则清空登录态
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
    // 中文摘要：账号密码或手机号登录，并持久化 token / 用户信息
    async login(payload: AuthLoginPayload) {
      const resp = await AuthApi.login(payload)
      this.accessToken = resp.accessToken
      this.user = resp.user
      localStorage.setItem('kapibala.accessToken', resp.accessToken)
      localStorage.setItem('kapibala.user', JSON.stringify(resp.user))
    },
    // 中文摘要：注册新账号并直接登录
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
    // 中文摘要：重新拉取当前用户资料并合并到本地
    async fetchMe() {
      const fresh = await AuthApi.me()
      // 只合并非 undefined 字段，避免覆盖本地已有的 coverImage 等字段
      const patch = Object.fromEntries(Object.entries(fresh).filter(([, v]) => v !== undefined))
      this.user = { ...(this.user || {}), ...patch } as UserProfile
      localStorage.setItem('kapibala.user', JSON.stringify(this.user))
    },
    // 中文摘要：退出登录并清理本地缓存
    async logout() {
      try { await AuthApi.logout() } catch { /* noop */ }
      this.accessToken = null
      this.user = null
      localStorage.removeItem('kapibala.accessToken')
      localStorage.removeItem('kapibala.user')
    }
  }
})
