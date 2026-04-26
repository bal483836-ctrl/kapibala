/**
 * Kapibala 社区埋点 SDK
 * 轻量级前端事件采集，支持批量上报、采样控制和会话管理
 */

export type TrackEventName =
  // 内容创作
  | 'content.post.created'
  | 'content.post.updated'
  | 'content.post.deleted'
  | 'content.note.created'
  | 'content.note.updated'
  | 'content.note.published'
  // 社区互动
  | 'community.post.liked'
  | 'community.post.unliked'
  | 'community.post.commented'
  | 'community.post.shared'
  | 'community.post.viewed'
  | 'community.post.bookmarked'
  | 'community.comment.liked'
  // 资源行为
  | 'resource.viewed'
  | 'resource.downloaded'
  | 'resource.purchased'
  | 'resource.rated'
  // 社交关系
  | 'social.followed'
  | 'social.unfollowed'
  | 'social.profile.viewed'
  // 搜索行为
  | 'search.queried'
  | 'search.result.clicked'
  | 'search.filter.applied'
  // AI 使用
  | 'ai.chat.started'
  | 'ai.chat.message.sent'
  | 'ai.generation.completed'
  | 'ai.model.selected'
  // 用户生命周期
  | 'user.registered'
  | 'user.login'
  | 'user.logout'
  | 'user.profile.updated'
  | 'user.avatar.updated'
  // 举报/风控
  | 'moderation.report.submitted'
  | string

export interface TrackEvent {
  eventName: TrackEventName
  category: string
  userId?: string | null
  distinctId?: string
  sessionId?: string
  properties?: Record<string, unknown>
  context?: {
    platform?: 'web' | 'mobile' | 'api'
    page?: string
    referrer?: string
  }
  occurredAt?: number
}

// ===== 事件分类映射 =====
const EVENT_CATEGORY_MAP: Record<string, string> = {
  'content.': 'content',
  'community.': 'community',
  'resource.': 'resource',
  'social.': 'social',
  'search.': 'search',
  'ai.': 'ai',
  'user.': 'user',
  'moderation.': 'moderation',
}

function inferCategory(eventName: string): string {
  for (const [prefix, cat] of Object.entries(EVENT_CATEGORY_MAP)) {
    if (eventName.startsWith(prefix)) return cat
  }
  return 'other'
}

// ===== 会话 ID =====
function getSessionId(): string {
  const key = 'kpbl_session_id'
  let sid = sessionStorage.getItem(key)
  if (!sid) {
    sid = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    sessionStorage.setItem(key, sid)
  }
  return sid
}

// ===== 核心 Tracker 类 =====
class KpblTracker {
  private queue: TrackEvent[] = []
  private userId: string | null = null
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private apiBase: string
  private readonly FLUSH_INTERVAL = 3000  // 3 秒批量上报
  private readonly MAX_QUEUE_SIZE = 20    // 队列满 20 条立即上报

  constructor() {
    this.apiBase = this.resolveApiBase()
    // 页面卸载时强制上报
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.flushSync())
      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushSync()
      })
    }
  }

  private resolveApiBase(): string {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE) {
      const base = String((import.meta as any).env.VITE_API_BASE).replace(/\/+$/, '')
      // 如果 VITE_API_BASE 是纯域名（如 http://localhost:4000），自动补充 /api 前缀
      if (!base.endsWith('/api') && !base.includes('/api/')) {
        return `${base}/api`
      }
      return base
    }
    return typeof window !== 'undefined' ? `${window.location.origin}/api` : '/api'
  }

  /** 设置当前用户 ID（登录后调用） */
  identify(userId: string | null) {
    this.userId = userId
  }

  /** 追踪事件 */
  track(eventName: TrackEventName, properties?: Record<string, unknown>) {
    // 获取或生成 distinctId（匿名用户稳定标识）
    let distinctId = this.userId || ''
    if (!distinctId && typeof localStorage !== 'undefined') {
      distinctId = localStorage.getItem('kpbl_distinct_id') || ''
      if (!distinctId) {
        distinctId = `anon_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
        try { localStorage.setItem('kpbl_distinct_id', distinctId) } catch { /* private mode */ }
      }
    }
    const event: TrackEvent = {
      eventName,
      category: inferCategory(eventName),
      userId: this.userId,
      distinctId,
      sessionId: getSessionId(),
      properties: properties || {},
      context: {
        platform: 'web',
        page: typeof window !== 'undefined' ? window.location.pathname : undefined,
        referrer: typeof document !== 'undefined' ? document.referrer || undefined : undefined,
      },
      occurredAt: Date.now(),
    } as TrackEvent
    this.queue.push(event)
    if (this.queue.length >= this.MAX_QUEUE_SIZE) {
      this.flush()
    } else {
      this.scheduleFlush()
    }
  }

  /** 页面浏览事件 */
  page(pageName: string, properties?: Record<string, unknown>) {
    this.track('page.viewed' as TrackEventName, { page: pageName, ...properties })
  }

  private scheduleFlush() {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush()
    }, this.FLUSH_INTERVAL)
  }

  /** 异步上报 */
  async flush(): Promise<void> {
    if (this.queue.length === 0) return
    const batch = this.queue.splice(0, 50)
    try {
      await fetch(`${this.apiBase}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      })
    } catch {
      // 上报失败静默处理，不影响用户体验
    }
  }

  /** 同步上报（页面卸载时使用 sendBeacon） */
  private flushSync() {
    if (this.queue.length === 0) return
    const batch = this.queue.splice(0, 50)
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(
        `${this.apiBase}/track`,
        JSON.stringify({ events: batch })
      )
    }
  }
}

// ===== 单例导出 =====
export const tracker = new KpblTracker()

// ===== 便捷方法 =====
export function trackEvent(eventName: TrackEventName, properties?: Record<string, unknown>) {
  tracker.track(eventName, properties)
}

export function identifyUser(userId: string | null) {
  tracker.identify(userId)
}

// ===== React Hook =====
export function useTrack() {
  return {
    track: trackEvent,
    identify: identifyUser,
  }
}
