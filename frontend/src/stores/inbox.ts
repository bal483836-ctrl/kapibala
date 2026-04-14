import { NotificationApi } from '@/api/endpoints'
import type { NotificationItem } from '@/types'
import { useAuthStore } from '@/stores/auth'

interface InboxState {
  items: NotificationItem[]
  loading: boolean
  hydrated: boolean
  activeId: string | null
}

function sortByCreatedAtDesc(items: NotificationItem[]) {
  return [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

export const useInboxStore = defineStore('inbox', {
  state: (): InboxState => ({
    items: [],
    loading: false,
    hydrated: false,
    activeId: null
  }),
  getters: {
    notificationItems: (state) => state.items.filter((item) => item.type !== 'dm'),
    dmItems: (state) => state.items.filter((item) => item.type === 'dm'),
    unreadNotificationCount: (state) => state.items.filter((item) => item.type !== 'dm' && !item.read).length,
    unreadDmCount: (state) => state.items.filter((item) => item.type === 'dm' && !item.read).length,
    totalUnread(): number {
      return this.unreadNotificationCount + this.unreadDmCount
    },
    activeItem: (state) => state.items.find((item) => item.id === state.activeId) || null
  },
  actions: {
    reset() {
      this.items = []
      this.loading = false
      this.hydrated = false
      this.activeId = null
    },
    async hydrate(force = false) {
      const auth = useAuthStore()
      if (!auth.isLoggedIn) {
        this.reset()
        return
      }
      if (this.loading) return
      if (this.hydrated && !force) return

      this.loading = true
      try {
        const items = await NotificationApi.list()
        this.items = sortByCreatedAtDesc(items)
        this.hydrated = true
        if (!this.activeId || !this.items.some((item) => item.id === this.activeId)) {
          this.activeId = this.items[0]?.id || null
        }
      } finally {
        this.loading = false
      }
    },
    visibleItems(tab: 'notif' | 'dm') {
      return tab === 'dm' ? this.dmItems : this.notificationItems
    },
    ensureActive(tab: 'notif' | 'dm') {
      const visible = this.visibleItems(tab)
      if (!visible.length) {
        this.activeId = null
        return
      }
      if (!this.activeId || !visible.some((item) => item.id === this.activeId)) {
        this.activeId = visible[0].id
      }
    },
    async select(id: string, tab: 'notif' | 'dm') {
      this.activeId = id
      this.ensureActive(tab)
      await this.markRead(id)
    },
    async markRead(id: string) {
      const found = this.items.find((item) => item.id === id)
      if (!found || found.read) return
      found.read = true
      try {
        await NotificationApi.markRead(id)
      } catch {
        found.read = false
      }
    },
    async markAll(tab: 'notif' | 'dm') {
      const scoped = this.visibleItems(tab)
      const unreadIds = scoped.filter((item) => !item.read).map((item) => item.id)
      if (!unreadIds.length) return
      this.items = this.items.map((item) => unreadIds.includes(item.id) ? { ...item, read: true } : item)
      try {
        await NotificationApi.markAllRead()
      } catch {
        this.items = this.items.map((item) => unreadIds.includes(item.id) ? { ...item, read: false } : item)
      }
    },
    appendLocalDm(body: string, seed?: Partial<NotificationItem>) {
      const draft: NotificationItem = {
        id: `local-dm-${Date.now()}`,
        type: 'dm',
        title: seed?.title || '新私信',
        body,
        read: true,
        avatar: seed?.avatar,
        refUrl: seed?.refUrl,
        createdAt: new Date().toISOString()
      }
      this.items = sortByCreatedAtDesc([draft, ...this.items])
      this.activeId = draft.id
      return draft
    }
  }
})
