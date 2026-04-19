import { defineStore } from 'pinia'

export type DetailKind = 'model' | 'dataset' | 'skill' | 'mcp' | 'svc' | 'tool' | 'video' | 'post'

interface UiState {
  loginOpen: boolean
  publishOpen: boolean
  publishKind: 'article' | 'video' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp' | null
  searchOpen: boolean
  searchScope: 'community' | 'web'
  msgDrawerOpen: boolean
  msgDrawerTab: 'notification' | 'dm' | 'order' | 'reply'
  msgDrawerExpanded: boolean
  notificationOpen: boolean
  detailOpen: boolean
  detailKind: DetailKind | null
  detailId: string | null
  toastMessage: string
  toastVisible: boolean
  toastType: 'info' | 'success' | 'error' | 'warning'
  preferDarkMode: boolean
  sidebarCollapsed: boolean
}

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
    sidebarCollapsed: false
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
    toast(message: string, type: UiState['toastType'] = 'info', duration = 1800) {
      this.toastMessage = message
      this.toastType = type
      this.toastVisible = true
      setTimeout(() => { this.toastVisible = false }, duration)
    },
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
          else if (this.detailOpen) this.closeDetail()
        }
      })
    }
  }
})
