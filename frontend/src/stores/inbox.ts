import type { DmMessage, DmThread, InboxSummary, NotificationItem } from '@/types'
import { InboxApi, NotificationApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'

interface InboxState {
  notifications: NotificationItem[]
  dmThreads: DmThread[]
  dmMessages: Record<string, DmMessage[]>
  summary: InboxSummary
  loading: boolean
  hydrated: boolean
  activeId: string | null
}

function sortNotifications(items: NotificationItem[]) {
  return [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

function sortThreads(items: DmThread[]) {
  return [...items].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
}

function sortMessages(items: DmMessage[]) {
  return [...items].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

export const useInboxStore = defineStore('inbox', {
  state: (): InboxState => ({
    notifications: [],
    dmThreads: [],
    dmMessages: {},
    summary: {
      notificationsUnread: 0,
      dmUnread: 0,
      totalUnread: 0
    },
    loading: false,
    hydrated: false,
    activeId: null
  }),
  getters: {
    notificationItems: (state) => state.notifications,
    unreadNotificationCount: (state) => state.summary.notificationsUnread,
    unreadDmCount: (state) => state.summary.dmUnread,
    totalUnread: (state) => state.summary.totalUnread,
    activeNotification: (state) => state.notifications.find((item) => item.id === state.activeId) || null,
    activeThread: (state) => state.dmThreads.find((item) => item.id === state.activeId || item.peerId === state.activeId) || null,
    activeMessages(): DmMessage[] {
      const peerId = this.activeThread?.peerId
      return peerId ? (this.dmMessages[peerId] || []) : []
    }
  },
  actions: {
    reset() {
      this.notifications = []
      this.dmThreads = []
      this.dmMessages = {}
      this.summary = {
        notificationsUnread: 0,
        dmUnread: 0,
        totalUnread: 0
      }
      this.loading = false
      this.hydrated = false
      this.activeId = null
    },
    setSummary(summary: InboxSummary) {
      this.summary = { ...summary }
    },
    mergeThread(thread: DmThread) {
      const next = this.dmThreads.filter((item) => item.peerId !== thread.peerId)
      next.unshift({ ...thread })
      this.dmThreads = sortThreads(next)
    },
    upsertMessage(message: DmMessage) {
      const existing = this.dmMessages[message.peerId] || []
      const next = existing.filter((item) => item.id !== message.id)
      next.push(message)
      this.dmMessages = {
        ...this.dmMessages,
        [message.peerId]: sortMessages(next)
      }
    },
    applyNotificationRead(id: string) {
      this.notifications = this.notifications.map((item) => item.id === id ? { ...item, read: true } : item)
    },
    applyAllNotificationsRead() {
      this.notifications = this.notifications.map((item) => ({ ...item, read: true }))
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
        const data = await InboxApi.bootstrap()
        this.notifications = sortNotifications(data.notifications)
        this.dmThreads = sortThreads(data.dmThreads)
        this.setSummary(data.summary)
        this.hydrated = true
        if (!this.activeId) {
          this.activeId = this.notifications[0]?.id || this.dmThreads[0]?.id || null
        }
      } finally {
        this.loading = false
      }
    },
    visibleItems(tab: 'notif' | 'dm') {
      return tab === 'dm' ? this.dmThreads : this.notificationItems
    },
    ensureActive(tab: 'notif' | 'dm') {
      const visible = this.visibleItems(tab)
      if (!visible.length) {
        this.activeId = null
        return
      }
      if (!this.activeId || !visible.some((item: { id: string }) => item.id === this.activeId)) {
        this.activeId = visible[0].id
      }
    },
    async select(id: string, tab: 'notif' | 'dm') {
      this.activeId = id
      this.ensureActive(tab)
      if (tab === 'notif') {
        await this.markNotificationRead(id)
        return
      }
      const thread = this.dmThreads.find((item) => item.id === id || item.peerId === id)
      if (!thread) return
      await this.hydrateThread(thread.peerId)
      await this.markDmThreadRead(thread.peerId)
    },
    async hydrateThread(peerId: string, force = false) {
      if (this.dmMessages[peerId] && !force) return
      const messages = await InboxApi.dmMessages(peerId)
      this.dmMessages = {
        ...this.dmMessages,
        [peerId]: sortMessages(messages)
      }
    },
    async markNotificationRead(id: string) {
      const found = this.notifications.find((item) => item.id === id)
      if (!found || found.read) return
      this.applyNotificationRead(id)
      this.setSummary({
        notificationsUnread: Math.max(0, this.summary.notificationsUnread - 1),
        dmUnread: this.summary.dmUnread,
        totalUnread: Math.max(0, this.summary.totalUnread - 1)
      })
      try {
        const result = await NotificationApi.markRead(id)
        this.setSummary(result.summary)
      } catch {
        found.read = false
      }
    },
    async markDmThreadRead(peerId: string) {
      const thread = this.dmThreads.find((item) => item.peerId === peerId)
      if (!thread || thread.unreadCount <= 0) return
      const unreadCount = thread.unreadCount
      this.dmThreads = this.dmThreads.map((item) => item.peerId === peerId ? { ...item, unreadCount: 0, lastMessageRead: true } : item)
      this.dmMessages = {
        ...this.dmMessages,
        [peerId]: (this.dmMessages[peerId] || []).map((item) => item.direction === 'in' ? { ...item, read: true } : item)
      }
      this.setSummary({
        notificationsUnread: this.summary.notificationsUnread,
        dmUnread: Math.max(0, this.summary.dmUnread - unreadCount),
        totalUnread: Math.max(0, this.summary.totalUnread - unreadCount)
      })
      try {
        const result = await InboxApi.markDmThreadRead(peerId)
        this.setSummary(result.summary)
      } catch {
        this.dmThreads = this.dmThreads.map((item) => item.peerId === peerId ? { ...item, unreadCount } : item)
      }
    },
    async markAll(tab: 'notif' | 'dm') {
      if (tab === 'notif') {
        const backup = this.notifications
        this.applyAllNotificationsRead()
        try {
          const result = await NotificationApi.markAllRead()
          this.setSummary(result.summary)
        } catch {
          this.notifications = backup
        }
        return
      }

      const unreadThreads = this.dmThreads.filter((item) => item.unreadCount > 0)
      for (const thread of unreadThreads) {
        await this.markDmThreadRead(thread.peerId)
      }
    },
    async sendDm(peerId: string, content: string) {
      const result = await InboxApi.sendDm(peerId, content)
      this.mergeThread(result.thread)
      this.upsertMessage(result.message)
      this.setSummary(result.summary)
      this.activeId = result.thread.id
      return result.message
    },
    applyRealtime(payload: Record<string, any>) {
      if (payload.type === 'inbox.dm.message' && payload.thread && payload.message) {
        this.mergeThread(payload.thread as DmThread)
        this.upsertMessage(payload.message as DmMessage)
        if (payload.summary) this.setSummary(payload.summary as InboxSummary)
        return
      }

      if (payload.type === 'inbox.dm.read' && payload.peerId) {
        const peerId = String(payload.peerId)
        this.dmThreads = this.dmThreads.map((item) => item.peerId === peerId ? { ...item, unreadCount: 0, lastMessageRead: true } : item)
        this.dmMessages = {
          ...this.dmMessages,
          [peerId]: (this.dmMessages[peerId] || []).map((item) => item.direction === 'in' ? { ...item, read: true } : item)
        }
        if (payload.summary) this.setSummary(payload.summary as InboxSummary)
        return
      }

      if (payload.type === 'inbox.notifications.read' && payload.id) {
        this.applyNotificationRead(String(payload.id))
        if (payload.summary) this.setSummary(payload.summary as InboxSummary)
        return
      }

      if (payload.type === 'inbox.notifications.read-all') {
        this.applyAllNotificationsRead()
        if (payload.summary) this.setSummary(payload.summary as InboxSummary)
      }
    }
  }
})
