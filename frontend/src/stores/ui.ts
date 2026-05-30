import { defineStore } from 'pinia'

export type DetailKind = 'model' | 'dataset' | 'skill' | 'mcp' | 'svc' | 'tool' | 'video' | 'post' | 'idea'

export type ReportTargetType = 'post' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp' | 'video' | 'service' | 'idea'

export interface ReportTarget {
  targetType: ReportTargetType
  targetId: string
  targetTitle?: string
}

export type ThemeMode = 'light' | 'dark'

const THEME_STORAGE_KEY = 'kapibala.themeMode'

function readStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'dark'
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
  return stored === 'light' ? 'light' : 'dark'
}

function resolveSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyThemeToDocument(mode: ThemeMode) {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = mode
  document.documentElement.style.colorScheme = mode
}

interface UiState {
  loginOpen: boolean
  publishOpen: boolean
  publishKind: 'article' | 'video' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp' | 'service' | 'idea' | null
  searchOpen: boolean
  searchScope: 'community' | 'web'
  msgDrawerOpen: boolean
  msgDrawerTab: 'notification' | 'announcement' | 'dm' | 'order' | 'reply'
  msgDrawerExpanded: boolean
  notificationOpen: boolean
  detailOpen: boolean
  detailKind: DetailKind | null
  detailId: string | null
  toastMessage: string
  toastVisible: boolean
  toastType: 'info' | 'success' | 'error' | 'warning'
  preferDarkMode: boolean
  themeMode: ThemeMode
  sidebarCollapsed: boolean
  reportOpen: boolean
  reportTarget: ReportTarget | null
}

// 中文：UI 全局状态 Store。集中管理登录/发布/搜索/消息抽屉/详情面板/Toast/主题/侧边栏/举报弹窗的开关与上下文。
export const useUiStore = defineStore('ui', {
  state: (): UiState => ({
    loginOpen: false,
    publishOpen: false,
    publishKind: null,
    searchOpen: false,
    searchScope: 'community',
    msgDrawerOpen: false,
    msgDrawerTab: 'notification',
    msgDrawerExpanded: false,
    notificationOpen: false,
    detailOpen: false,
    detailKind: null,
    detailId: null,
    toastMessage: '',
    toastVisible: false,
    toastType: 'info',
    preferDarkMode: true,
    themeMode: readStoredThemeMode(),
    sidebarCollapsed: false,
    reportOpen: false,
    reportTarget: null
  }),
  actions: {
    openLogin() { this.loginOpen = true },
    closeLogin() { this.loginOpen = false },
    openPublish(kind: UiState['publishKind'] = null) {
      this.publishKind = kind
      this.publishOpen = true
    },
    closePublish() { this.publishOpen = false; this.publishKind = null },
    openSearch(scope: UiState['searchScope'] = 'community') {
      this.searchScope = scope
      this.searchOpen = true
    },
    closeSearch() { this.searchOpen = false },
    toggleMsgDrawer(tab?: UiState['msgDrawerTab']) {
      if (tab) this.msgDrawerTab = tab
      this.msgDrawerOpen = !this.msgDrawerOpen
    },
    openMsgDrawer(tab: UiState['msgDrawerTab'] = 'notification') {
      this.msgDrawerTab = tab
      this.msgDrawerOpen = true
    },
    closeMsgDrawer() { this.msgDrawerOpen = false; this.msgDrawerExpanded = false },
    openDetail(kind: DetailKind, id: string) {
      this.detailKind = kind
      this.detailId = id
      this.detailOpen = true
    },
    closeDetail() { this.detailOpen = false; this.detailKind = null; this.detailId = null },
    // 中文摘要：弹出全局 Toast 提示，到时自动消失
    toast(message: string, type: UiState['toastType'] = 'info', duration = 1800) {
      this.toastMessage = message
      this.toastType = type
      this.toastVisible = true
      setTimeout(() => { this.toastVisible = false }, duration)
    },
    // 中文摘要：绑定全局快捷键（Cmd/Ctrl+K 打开搜索、Esc 关闭弹层）
    bindGlobalHotkeys() {
      window.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault()
          this.openSearch()
        }
        if (e.key === 'Escape') {
          if (this.searchOpen) this.closeSearch()
          else if (this.loginOpen) this.closeLogin()
          else if (this.publishOpen) this.closePublish()
          else if (this.reportOpen) this.closeReport()
          else if (this.detailOpen) this.closeDetail()
        }
      })
    },
    // 中文摘要：应用主题到 documentElement 并持久化到本地存储
    applyTheme(mode?: ThemeMode) {
      const next = mode || this.themeMode || resolveSystemTheme()
      this.themeMode = next
      this.preferDarkMode = next === 'dark'
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(THEME_STORAGE_KEY, next)
      }
      applyThemeToDocument(next)
    },
    toggleTheme() {
      const next: ThemeMode = this.themeMode === 'dark' ? 'light' : 'dark'
      this.applyTheme(next)
      return next
    },
    initTheme() {
      this.applyTheme(readStoredThemeMode())
    },
    openReport(target: ReportTarget) {
      this.reportTarget = target
      this.reportOpen = true
    },
    closeReport() {
      this.reportOpen = false
      this.reportTarget = null
    }
  }
})
