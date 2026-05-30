import type { DmMessage, MessageCenterItem, MessageCenterSummary, MessageCenterTab } from '@/types'
import { InboxApi, MessageCenterApi, NotificationApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'

interface InboxState {
  notifications: MessageCenterItem[]
  announcements: MessageCenterItem[]
  replies: MessageCenterItem[]
  orders: MessageCenterItem[]
  dmThreads: MessageCenterItem[]
  dmMessages: Record<string, DmMessage[]>
  summary: MessageCenterSummary
  loading: boolean
  hydrated: boolean
  activeByTab: Record<MessageCenterTab, string | null>
}

function sortItems(items: MessageCenterItem[]) {
  return [...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

function sortMessages(items: DmMessage[]) {
  return [...items].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

function emptySummary(): MessageCenterSummary {
  return {
    notificationUnread: 0,
    replyUnread: 0,
    dmUnread: 0,
    orderUnread: 0,
    totalUnread: 0
  }
}

// 中文：消息中心 Store。统一管理通知/公告/回复/订单/私信五个 Tab 的列表、未读汇总与活跃项。
export const useInboxStore = defineStore('inbox', {
  state: (): InboxState => ({
    notifications: [],
    announcements: [],
    replies: [],
    orders: [],
    dmThreads: [],
    dmMessages: {},
    summary: emptySummary(),
    loading: false,
    hydrated: false,
    activeByTab: {
      notification: null,
      announcement: null,
      reply: null,
      order: null,
      dm: null
    }
  }),
  getters: {
    notificationItems: (state): MessageCenterItem[] => state.notifications,
    replyItems: (state): MessageCenterItem[] => state.replies,
    orderItems: (state): MessageCenterItem[] => state.orders,
    unreadNotificationCount: (state): number => state.summary.notificationUnread,
    unreadReplyCount: (state): number => state.summary.replyUnread,
    unreadOrderCount: (state): number => state.summary.orderUnread,
    unreadDmCount: (state): number => state.summary.dmUnread,
    totalUnread: (state): number => state.summary.totalUnread,
    activeNotification: (state): MessageCenterItem | null => state.notifications.find((item) => item.id === state.activeByTab.notification) || null,
    activeReply: (state): MessageCenterItem | null => state.replies.find((item) => item.id === state.activeByTab.reply) || null,
    activeOrder: (state): MessageCenterItem | null => state.orders.find((item) => item.id === state.activeByTab.order) || null,
    activeThread: (state): MessageCenterItem | null => state.dmThreads.find((item) => item.id === state.activeByTab.dm || item.peerId === state.activeByTab.dm) || null,
    activeMessages: (state): DmMessage[] => {
      const activeId = state.activeByTab.dm
      const thread = state.dmThreads.find((item) => item.id === activeId || item.peerId === activeId)
      const peerId = thread?.peerId
      return peerId ? (state.dmMessages[peerId] || []) : []
    }
  },
  actions: {
    reset() {
      this.notifications = []
      this.announcements = []
      this.replies = []
      this.orders = []
      this.dmThreads = []
      this.dmMessages = {}
      this.summary = emptySummary()
      this.loading = false
      this.hydrated = false
      this.activeByTab = {
        notification: null,
        announcement: null,
        reply: null,
        order: null,
        dm: null
      }
    },
    currentItems(tab: MessageCenterTab) {
      if (tab === 'notification') return this.notifications
      if (tab === 'announcement') return this.announcements
      if (tab === 'reply') return this.replies
      if (tab === 'order') return this.orders
      return this.dmThreads
    },
    currentActive(tab: MessageCenterTab) {
      const activeId = this.activeByTab[tab]
      return this.currentItems(tab).find((item) => item.id === activeId) || null
    },
    setSummary(summary: MessageCenterSummary) {
      this.summary = { ...summary }
    },
    setActive(tab: MessageCenterTab, id: string | null) {
      this.activeByTab = {
        ...this.activeByTab,
        [tab]: id
      }
    },
    ensureActive(tab: MessageCenterTab) {
      const visible = this.currentItems(tab)
      if (!visible.length) {
        this.setActive(tab, null)
        return
      }
      const activeId = this.activeByTab[tab]
      if (!activeId || !visible.some((item) => item.id === activeId)) {
        this.setActive(tab, visible[0].id)
      }
    },
    markLocalRead(tab: MessageCenterTab, id: string) {
      const mapper = (item: MessageCenterItem) => item.id === id ? { ...item, unread: false, unreadCount: 0 } : item
      if (tab === 'notification') this.notifications = this.notifications.map(mapper)
      else if (tab === 'announcement') this.announcements = this.announcements.map(mapper)
      else if (tab === 'reply') this.replies = this.replies.map(mapper)
      else if (tab === 'order') this.orders = this.orders.map(mapper)
      else this.dmThreads = this.dmThreads.map(mapper)
    },
    markAllLocal(tab: MessageCenterTab) {
      const mapper = (item: MessageCenterItem) => ({ ...item, unread: false, unreadCount: 0 })
      if (tab === 'notification') this.notifications = this.notifications.map(mapper)
      else if (tab === 'announcement') this.announcements = this.announcements.map(mapper)
      else if (tab === 'reply') this.replies = this.replies.map(mapper)
      else if (tab === 'order') this.orders = this.orders.map(mapper)
      else {
        this.dmThreads = this.dmThreads.map(mapper)
        this.dmMessages = Object.fromEntries(
          Object.entries(this.dmMessages).map(([peerId, items]) => [peerId, items.map((item) => item.direction === 'in' ? { ...item, read: true } : item)])
        )
      }
    },
    // 中文摘要：拉取消息中心数据，按 official 分流通知与公告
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
        const data = await MessageCenterApi.bootstrap()
        // 将 official=true 的通知分流到公告 tab，其余保留在通知 tab
        const allNotifications = sortItems(data.notifications)
        this.announcements = allNotifications.filter((item) => !!(item.official || item.meta?.official))
        this.notifications = allNotifications.filter((item) => !(item.official || item.meta?.official))
        this.replies = sortItems(data.replies)
        this.orders = sortItems(data.orders)
        this.dmThreads = sortItems(data.dmThreads)
        this.setSummary(data.summary)
        this.hydrated = true
        this.ensureActive('notification')
        this.ensureActive('announcement')
        this.ensureActive('reply')
        this.ensureActive('order')
        this.ensureActive('dm')
      } finally {
        this.loading = false
      }
    },
    // 中文摘要：选中某条消息，并根据 tab 触发相应的已读 / 拉取动作
    async select(id: string, tab: MessageCenterTab) {
      this.setActive(tab, id)
      this.ensureActive(tab)
      if (tab === 'notification' || tab === 'announcement' || tab === 'reply') {
        await this.markNotificationRead(id, tab)
        return
      }
      if (tab === 'order') {
        await this.markOrderRead(id)
        return
      }
      const thread = this.dmThreads.find((item) => item.id === id || item.peerId === id)
      if (!thread?.peerId) return
      await this.hydrateThread(thread.peerId)
      await this.markDmThreadRead(thread.peerId)
    },
    // 中文摘要：按 peerId 拉取单个私信会话的全部消息并缓存
    async hydrateThread(peerId: string, force = false) {
      if (this.dmMessages[peerId] && !force) return
      const messages = await InboxApi.dmMessages(peerId)
      this.dmMessages = {
        ...this.dmMessages,
        [peerId]: sortMessages(messages)
      }
    },
    // 中文摘要：标记单条通知/公告/回复为已读，并同步刷新各 Tab 与未读汇总
    async markNotificationRead(id: string, tab: 'notification' | 'announcement' | 'reply' = 'notification') {
      const found = this.currentItems(tab).find((item) => item.id === id)
      if (!found || !found.unread) return
      this.markLocalRead(tab, id)
      try {
        await NotificationApi.markRead(id)
        const next = await MessageCenterApi.bootstrap(20)
        // 重新分流 official 通知到公告 bucket
        const allNotifs = sortItems(next.notifications)
        this.announcements = allNotifs.filter((item) => !!(item.official || item.meta?.official))
        this.notifications = allNotifs.filter((item) => !(item.official || item.meta?.official))
        this.replies = sortItems(next.replies)
        this.orders = sortItems(next.orders)
        this.dmThreads = sortItems(next.dmThreads)
        this.setSummary(next.summary)
      } catch {
        found.unread = true
      }
    },
    // 中文摘要：标记订单消息为已读
    async markOrderRead(id: string) {
      const found = this.orders.find((item) => item.id === id || item.orderId === id)
      if (!found || !found.unread) return
      this.markLocalRead('order', found.id)
      try {
        const result = await MessageCenterApi.markOrderRead(found.orderId || found.id)
        this.setSummary(result.summary)
      } catch {
        found.unread = true
      }
    },
    // 中文摘要：标记某个私信会话为已读
    async markDmThreadRead(peerId: string) {
      const thread = this.dmThreads.find((item) => item.peerId === peerId)
      if (!thread || !thread.unread) return
      this.markLocalRead('dm', thread.id)
      this.dmMessages = {
        ...this.dmMessages,
        [peerId]: (this.dmMessages[peerId] || []).map((item) => item.direction === 'in' ? { ...item, read: true } : item)
      }
      try {
        await InboxApi.markDmThreadRead(peerId)
        const data = await MessageCenterApi.bootstrap(20)
        this.dmThreads = sortItems(data.dmThreads)
        this.setSummary(data.summary)
      } catch {
        thread.unread = true
      }
    },
    // 中文摘要：将某个 Tab 下全部消息标为已读
    async markAll(tab: MessageCenterTab) {
      this.markAllLocal(tab)
      try {
        const result = await MessageCenterApi.markAllRead(tab)
        this.setSummary(result.summary)
      } catch {
        await this.hydrate(true)
      }
    },
    // 中文摘要：打开私信会话，若不存在则本地新建一个占位会话
    async openDmThread(options: {
      peerId: string
      actorName: string
      actorAvatar?: string | null
      subtitle?: string
      actorSubtitle?: string
      avatarColor?: string
    }) {
      const auth = useAuthStore()
      if (!auth.isLoggedIn) throw new Error('AUTH_REQUIRED')

      await this.hydrate()

      let thread = this.dmThreads.find((item) => item.peerId === options.peerId || item.id === options.peerId)
      if (!thread) {
        const createdAt = new Date().toISOString()
        const label = options.actorName.trim().slice(0, 1).toUpperCase() || 'K'
        thread = {
          id: options.peerId,
          tab: 'dm',
          unread: false,
          badgeLabel: '私信',
          actorName: options.actorName,
          actorAvatar: options.actorAvatar || null,
          actorLabel: label,
          actorSubtitle: options.actorSubtitle || '开始新的私信对话',
          avatarColor: options.avatarColor || 'linear-gradient(135deg,#6e56cf,#4f46e5)',
          title: `与 ${options.actorName} 的私信对话`,
          summary: '发送第一条消息开始沟通',
          detailTitle: `与 ${options.actorName} 的私信对话`,
          detailBody: '你可以在这里继续发送真实私信消息。',
          createdAt,
          quickActions: ['你好，想和你交流一下', '方便进一步沟通吗？'],
          peerId: options.peerId,
          unreadCount: 0,
          subtitle: options.subtitle || '',
          avatar: options.actorAvatar || null
        }
        this.dmThreads = sortItems([thread as MessageCenterItem, ...this.dmThreads])
      }

      const targetThread = thread as MessageCenterItem
      await this.select(targetThread.peerId || targetThread.id, 'dm')
      return targetThread
    },
    // 中文摘要：发送私信并刷新会话数据
    async sendDm(peerId: string, content: string) {
      const result = await InboxApi.sendDm(peerId, content)
      await this.hydrate(true)
      await this.hydrateThread(peerId, true)
      this.setActive('dm', result.thread.id)
      return result.message
    },
    // 中文摘要：卖家交付订单成果物
    async deliverOrder(orderId: string, deliverable: string) {
      const result = await MessageCenterApi.deliverOrder(orderId, deliverable)
      this.setSummary(result.summary)
      await this.hydrate(true)
      return result.order
    },
    // 中文摘要：买家确认订单完成并可附评分评论
    async confirmOrder(orderId: string, body: { rating?: number; review?: string } = {}) {
      const result = await MessageCenterApi.confirmOrder(orderId, body)
      this.setSummary(result.summary)
      await this.hydrate(true)
      return result
    },
    // 中文摘要：处理实时推送（WebSocket）事件，触发重新拉取
    applyRealtime(payload: Record<string, any>) {
      if (payload.type === 'inbox.dm.message' && payload.thread && payload.message) {
        this.hydrate(true).catch(() => undefined)
        return
      }

      if (payload.type === 'inbox.dm.read' || payload.type === 'inbox.notifications.read' || payload.type === 'inbox.notifications.read-all') {
        this.hydrate(true).catch(() => undefined)
      }
    }
  }
})
