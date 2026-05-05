/**
 * Kapibala 独立管理后台 — API 客户端
 * 连接社区后端 /api/admin/* 接口，支持同域自动检测和手动指定 API 地址
 */

/* 默认使用同域 /api，开发时可通过登录页输入或环境变量覆盖 */
export function resolveApiBase(override?: string): string {
  if (override && override.trim()) return override.replace(/\/+$/, '')
  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE) {
    return String((import.meta as any).env.VITE_API_BASE).replace(/\/+$/, '')
  }
  return `${window.location.origin}/api`
}

export type AdminSession = {
  apiBase: string
  accessToken: string
  user: {
    id: string
    username: string
    nickname: string
    role: string
    avatar?: string
  }
}

export type AdminListResult<T> = {
  total: number
  page: number
  pageSize: number
  hasMore: boolean
  items: T[]
}

/* ===== Token 刷新 ===== */
let _refreshing: Promise<string> | null = null

/** 使用 refresh cookie 换取新 access token */
export async function refreshAdminToken(apiBase: string): Promise<string> {
  if (_refreshing) return _refreshing
  _refreshing = (async () => {
    const base = apiBase || resolveApiBase()
    const res = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    })
    if (!res.ok) throw new Error('登录已过期，请重新登录')
    const data = await res.json()
    return data.accessToken as string
  })()
  try {
    return await _refreshing
  } finally {
    _refreshing = null
  }
}

/* ===== 通用请求 ===== */
async function request<T>(path: string, options: RequestInit & { apiBase?: string; accessToken?: string } = {}): Promise<T> {
  const { apiBase, accessToken, headers, ...rest } = options
  const base = apiBase || resolveApiBase()

  async function doFetch(token: string | undefined) {
    return fetch(`${base}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers || {}),
      },
    })
  }

  let response = await doFetch(accessToken)

  // 401 时自动尝试刷新 token 并重试一次
  if (response.status === 401 && accessToken) {
    try {
      const newToken = await refreshAdminToken(base)
      // 通知调用方更新 session（通过全局回调）
      if (typeof _onTokenRefreshed === 'function') _onTokenRefreshed(newToken)
      response = await doFetch(newToken)
    } catch {
      // 刷新失败，抛出登录过期错误，让 Home 组件清除 session
      const err = new Error('登录已过期，请重新登录')
      ;(err as any).code = 'AUTH_EXPIRED'
      throw err
    }
  }

  const text = await response.text()
  let payload: any = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      // 后端返回了非 JSON 内容（如 HTML 错误页），直接抛出状态码错误
      if (!response.ok) {
        throw new Error(`请求失败：${response.status} ${response.statusText}`)
      }
      // 2xx 但非 JSON，返回 null
      return null as unknown as T
    }
  }
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `请求失败：${response.status}`)
  }
  return payload as T
}

/* ===== Token 刷新回调（由 Home 组件注册，用于同步更新内存 session） ===== */
let _onTokenRefreshed: ((newToken: string) => void) | null = null
export function setOnTokenRefreshed(cb: (newToken: string) => void) {
  _onTokenRefreshed = cb
}

/* ===== 认证 ===== */
export async function loginAdmin(input: { apiBase?: string; username: string; password: string }): Promise<AdminSession> {
  const apiBase = resolveApiBase(input.apiBase)
  const result = await request<{ accessToken: string; user: AdminSession['user'] }>('/auth/login', {
    apiBase,
    method: 'POST',
    body: JSON.stringify({ method: 'password', username: input.username, password: input.password }),
  })
  return { apiBase, accessToken: result.accessToken, user: result.user }
}

export async function getAdminMe(session: AdminSession) {
  return request<AdminSession['user'] & Record<string, unknown>>('/auth/me', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/* ===== 仪表盘 ===== */
export async function getOverview(session: AdminSession, days = 7) {
  return request<any>(`/admin/overview?days=${days}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/** 获取扩展概览数据（30天用户增长趋势） */
export async function getOverviewExtended(session: AdminSession, days = 30) {
  return request<any>(`/admin/overview?days=${days}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/* ===== 用户管理 ===== */
export async function getUsers(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; role?: string; status?: string } = {}) {
  const { page = 1, pageSize = 20, query, role = 'all', status = 'all' } = params
  let url = `/admin/users?page=${page}&pageSize=${pageSize}&role=${role}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getUserDetail(session: AdminSession, userId: string) {
  return request<any>(`/admin/users/${userId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function updateUserStatus(session: AdminSession, userId: string, action: 'suspend' | 'activate', reason?: string) {
  return request<{ item: any }>(`/admin/users/${userId}/status`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 内容管理 — 帖子 ===== */
export async function getPosts(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; status?: string; type?: string } = {}) {
  const { page = 1, pageSize = 20, query, status = 'all', type = 'all' } = params
  let url = `/admin/content/posts?page=${page}&pageSize=${pageSize}&status=${status}&type=${type}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function reviewPost(session: AdminSession, postId: string, action: 'approve' | 'takedown' | 'restore' | 'feature' | 'unfeature' | 'hide' | 'publish' | 'suggest' | 'reject', reason?: string) {
  return request<{ item: any }>(`/admin/content/posts/${postId}/review`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/** 拉取帖子完整正文（contentMarkdown / contentHtml / cover / tags）用于"预览=发布"同款渲染 */
export async function getPostDetail(session: AdminSession, postId: string) {
  return request<{ item: any }>(`/admin/content/posts/${postId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/* ===== 内容管理 — 笔记 ===== */
export async function getNotes(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; status?: string } = {}) {
  const { page = 1, pageSize = 20, query, status = 'all' } = params
  let url = `/admin/content/notes?page=${page}&pageSize=${pageSize}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function reviewNote(session: AdminSession, noteId: string, action: 'approve' | 'make_public' | 'make_private' | 'pin' | 'unpin', reason?: string) {
  return request<{ item: any }>(`/admin/content/notes/${noteId}/review`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/** 拉取笔记完整正文用于"预览=发布"同款渲染 */
export async function getNoteDetail(session: AdminSession, noteId: string) {
  return request<{ item: any }>(`/admin/content/notes/${noteId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/* ===== 内容管理 — 资源（模型/工具/视频/服务等） ===== */
export async function getResources(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; type?: string; status?: string } = {}) {
  const { page = 1, pageSize = 24, query, type = 'all', status = 'all' } = params
  let url = `/admin/content/resources?page=${page}&pageSize=${pageSize}&type=${type}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function reviewResource(session: AdminSession, type: string, resourceId: string, action: 'approve' | 'reject' | 'pause' | 'publish' | 'suggest', reason?: string) {
  return request<{ item: any }>(`/admin/content/resources/${type}/${resourceId}/review`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 举报管理 ===== */
export async function getReports(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; status?: string; targetType?: string } = {}) {
  const { page = 1, pageSize = 20, query, status = 'all', targetType = 'all' } = params
  let url = `/admin/reports?page=${page}&pageSize=${pageSize}&status=${status}&targetType=${targetType}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function resolveReport(session: AdminSession, reportId: string, action: 'accept' | 'dismiss' | 'reviewing', reason?: string) {
  return request<{ item: any }>(`/admin/reports/${reportId}/resolve`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 内容管理 — 统一举报/下架 ===== */

export type AdminReportSummary = {
  key: string
  targetType: string
  targetId: string
  count: number
  latestReportId: string
  latestReason: string
  latestStatus: string
  latestCreatedAt: string
  reporters: Array<{ id: string; nickname: string | null; username: string | null }>
  reportIds: string[]
}

/** 批量查询一组内容上是否存在“活跃举报” */
export async function lookupReports(
  session: AdminSession,
  targets: Array<{ targetType: string; targetId: string }>,
  options: { includeResolved?: boolean } = {},
) {
  if (!targets.length) return { reports: {} as Record<string, AdminReportSummary> }
  return request<{ reports: Record<string, AdminReportSummary> }>(`/admin/reports/lookup`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ targets, includeResolved: !!options.includeResolved }),
  })
}

/** 统一下架接口：按 sourceType 下架并通知作者/举报者 */
export async function takedownContent(
  session: AdminSession,
  payload: {
    sourceType: string
    sourceId: string
    reason: string
    reportIds?: string[]
    replyToReporters?: string
  },
) {
  return request<{ ok: boolean; resolvedReports: number; notifiedReporters: number; notifiedAuthor: number }>(`/admin/content/takedown`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 仅向举报者发送站内信回复，不下架内容 */
export async function replyReporters(
  session: AdminSession,
  payload: {
    sourceType: string
    sourceId: string
    message: string
    reportIds?: string[]
    markStatus?: 'reviewing' | 'dismiss' | 'keep'
  },
) {
  return request<{ ok: boolean; notified: number; reports: number }>(`/admin/content/reply-reporters`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** 恢复上架：将被下架的内容重新设为已发布状态 */
export async function restoreContent(
  session: AdminSession,
  payload: {
    sourceType: string
    sourceId: string
    note?: string
  },
) {
  return request<{ ok: boolean; notifiedAuthor: number }>(`/admin/content/restore`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/* ===== 财务管理 ===== */
export async function getVerifications(session: AdminSession, params: { page?: number; pageSize?: number; status?: string; query?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all', query } = params
  let url = `/admin/finance/verifications?page=${page}&pageSize=${pageSize}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getBankAccounts(session: AdminSession, params: { page?: number; pageSize?: number; status?: string; query?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all', query } = params
  let url = `/admin/finance/bank-accounts?page=${page}&pageSize=${pageSize}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getWithdrawals(session: AdminSession, params: { page?: number; pageSize?: number; status?: string; query?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all', query } = params
  let url = `/admin/finance/withdrawals?page=${page}&pageSize=${pageSize}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any> & { totalAmount: number }>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function batchReviewWithdrawals(session: AdminSession, ids: string[], decision: 'approve' | 'reject' | 'process' | 'success' | 'fail' | 'risk_block', reason?: string) {
  return request<{ processed: number; decision: string; items: any[] }>('/admin/finance/withdrawals/batch-review', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ ids, decision, reason }),
  })
}

export async function createTestTopup(session: AdminSession, body: { userId?: string; keyword?: string; amount: number; note?: string; channel?: 'mock' | 'alipay' | 'wechat' | 'stripe' }) {
  return request<{ ok: boolean; item: any }>('/admin/finance/topups/test-credit', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/* ===== 订单管理 ===== */
export async function getOrders(session: AdminSession, params: { page?: number; pageSize?: number; status?: string; query?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all', query } = params
  let url = `/admin/orders?page=${page}&pageSize=${pageSize}&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function resolveOrderDispute(session: AdminSession, orderId: string, action: 'refund' | 'extend_receipt' | 'reject', reason?: string) {
  return request<{ item: any; resolution: string }>(`/admin/orders/${orderId}/dispute`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 公告管理（公告独立于帖子审核流程） ===== */
export async function getAnnouncements(session: AdminSession, params: { page?: number; pageSize?: number; status?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all' } = params
  let url = `/admin/announcements?page=${page}&pageSize=${pageSize}&status=${status}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function createAnnouncement(session: AdminSession, body: { title: string; content: string; visibility?: 'public' | 'private' }) {
  return request<{ item: any }>('/admin/announcements', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({
      title: body.title,
      contentMarkdown: body.content,
      visibility: body.visibility === 'private' ? 'PRIVATE' : 'PUBLIC',
    }),
  })
}

export async function updateAnnouncement(session: AdminSession, postId: string, body: { title?: string; content?: string }) {
  return request<{ item: any }>(`/admin/announcements/${postId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify({
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.content !== undefined ? { contentMarkdown: body.content } : {}),
    }),
  })
}

export async function publishAnnouncement(session: AdminSession, postId: string) {
  return request<{ item: any }>(`/admin/announcements/${postId}/publish`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
  })
}

export async function unpublishAnnouncement(session: AdminSession, postId: string) {
  return request<{ item: any }>(`/admin/announcements/${postId}/unpublish`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
  })
}

export async function deleteAnnouncement(session: AdminSession, postId: string) {
  return request<{ ok: boolean }>(`/admin/announcements/${postId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'DELETE',
  })
}

/** 定时发布：先创建为草稿，前端定时器到时调用 publishAnnouncement */
export async function scheduleAnnouncement(session: AdminSession, body: { title: string; content: string; scheduledAt: string }) {
  return createAnnouncement(session, { title: body.title, content: body.content, visibility: 'private' })
}

/** 将草稿公告发布 */
export async function publishScheduledAnnouncement(session: AdminSession, postId: string) {
  return publishAnnouncement(session, postId)
}

/** 发布公告时推送全站通知 */
export async function pushAnnouncementNotification(session: AdminSession, body: { postId: string; title: string; summary: string; contentMarkdown?: string }) {
  return request<{ ok: boolean }>('/admin/announcements/notify', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(body),
  })
}

/* ===== 系统 ===== */
export async function getAuditLogs(session: AdminSession, params: { page?: number; pageSize?: number; entityType?: string; action?: string } = {}) {
  const { page = 1, pageSize = 20, entityType, action } = params
  let url = `/admin/system/logs?page=${page}&pageSize=${pageSize}`
  if (entityType) url += `&entityType=${encodeURIComponent(entityType)}`
  if (action) url += `&action=${encodeURIComponent(action)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getSystemMonitor(session: AdminSession) {
  return request<any>('/admin/system/monitor', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/* ===== 管理员独立资料（AdminProfile，与社区账号完全隔离） ===== */

/** 获取管理员后台展示资料 */
export async function getAdminProfile(session: AdminSession): Promise<{ adminId: string; displayName: string; avatar: string | null; bio: string | null }> {
  return request<any>('/admin/profile', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/** 更新管理员后台展示资料（不影响社区账号） */
export async function updateAdminProfile(session: AdminSession, body: { displayName?: string; avatar?: string | null; bio?: string | null }) {
  return request<any>('/admin/profile', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

/** 上传管理员头像文件（POST /admin/profile/avatar，multipart，存入独立路径） */
export async function uploadAdminAvatar(session: AdminSession, file: File): Promise<{ url: string }> {
  const formData = new FormData()
  formData.append('file', file)
  const base = session.apiBase

  async function doUpload(token: string) {
    return fetch(`${base}/admin/profile/avatar`, {
      method: 'POST',
      credentials: 'include',
      // 注意：不设置 Content-Type，让浏览器自动设置 multipart/form-data boundary
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    })
  }

  let response = await doUpload(session.accessToken)

  // 401 时自动刷新 token 并重试一次（与 request() 保持一致）
  if (response.status === 401) {
    try {
      const newToken = await refreshAdminToken(base)
      if (typeof _onTokenRefreshed === 'function') _onTokenRefreshed(newToken)
      response = await doUpload(newToken)
    } catch {
      const err = new Error('登录已过期，请重新登录')
      ;(err as any).code = 'AUTH_EXPIRED'
      throw err
    }
  }

  const text = await response.text()
  let payload: any = null
  try { payload = JSON.parse(text) } catch { /* ignore */ }
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `上传失败：${response.status}`)
  }
  return payload as { url: string }
}

/* ===== 内容管理 — Idea ===== */
export async function getIdeas(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; status?: string } = {}) {
  const { page = 1, pageSize = 20, query, status = 'all' } = params
  let url = `/admin/content/resources?page=${page}&pageSize=${pageSize}&type=idea&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function reviewIdea(session: AdminSession, ideaId: string, action: 'approve' | 'reject' | 'suggest', reason?: string) {
  return request<{ item: any }>(`/admin/content/resources/idea/${ideaId}/review`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 内容管理 — 服务 ===== */
export async function getServices(session: AdminSession, params: { page?: number; pageSize?: number; query?: string; status?: string } = {}) {
  const { page = 1, pageSize = 20, query, status = 'all' } = params
  let url = `/admin/content/resources?page=${page}&pageSize=${pageSize}&type=service&status=${status}`
  if (query) url += `&query=${encodeURIComponent(query)}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function reviewService(session: AdminSession, serviceId: string, action: 'approve' | 'reject' | 'suggest', reason?: string) {
  return request<{ item: any }>(`/admin/content/resources/service/${serviceId}/review`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  })
}

/* ===== 运营管理 — 用户反馈（社区共建） ===== */
export async function getFeedbacks(session: AdminSession, params: { page?: number; pageSize?: number; status?: string; category?: string } = {}) {
  const { page = 1, pageSize = 30, status = 'all', category = 'all' } = params
  const url = `/admin/feedback?page=${page}&pageSize=${pageSize}&status=${status}&category=${category}`
  return request<AdminListResult<any>>(url, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getFeedbackDetail(session: AdminSession, feedbackId: string) {
  return request<{ item: any }>(`/admin/feedback/${feedbackId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function replyFeedback(
  session: AdminSession,
  feedbackId: string,
  body: { replyType: 'notification' | 'dm'; message: string; status?: string; adminNote?: string }
) {
  return request<{ ok: boolean; status: string }>(`/admin/feedback/${feedbackId}/reply`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function updateFeedbackStatus(
  session: AdminSession,
  feedbackId: string,
  status: 'pending' | 'in_review' | 'replied' | 'closed',
  adminNote?: string
) {
  return request<{ item: any }>(`/admin/feedback/${feedbackId}/status`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PATCH',
    body: JSON.stringify({ status, adminNote }),
  })
}


/* ===== 站点配置（SiteConfig）===== */

/** 读取站点配置（管理员） */
export async function getSiteConfig(session: AdminSession, key: string): Promise<{ key: string; value: any; updatedAt: string | null }> {
  return request(`/admin/site-config/${key}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

/** 写入/更新站点配置（管理员） */
export async function setSiteConfig(session: AdminSession, key: string, value: any): Promise<{ key: string; value: any; updatedAt: string }> {
  return request(`/admin/site-config/${key}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify({ value }),
  })
}

/** 上传站点配置图片（Banner 图片等），返回可访问的 URL */
export async function uploadSiteConfigImage(session: AdminSession, file: File): Promise<{ url: string }> {
  const formData = new FormData()
  formData.append('file', file)
  const base = session.apiBase
  async function doUpload(token: string) {
    return fetch(`${base}/admin/site-config/upload`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    })
  }
  let response = await doUpload(session.accessToken)
  if (response.status === 401) {
    try {
      const newToken = await refreshAdminToken(base)
      if (typeof _onTokenRefreshed === 'function') _onTokenRefreshed(newToken)
      response = await doUpload(newToken)
    } catch {
      const err = new Error('登录已过期，请重新登录')
      ;(err as any).code = 'AUTH_EXPIRED'
      throw err
    }
  }
  const text = await response.text()
  let payload: any = null
  try { payload = JSON.parse(text) } catch { /* ignore */ }
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `上传失败：${response.status}`)
  }
  return payload as { url: string }
}

/* ===== 数据统计 — 埋点数据查询（供 Analytics 模块使用）===== */
export type TrackEventItem = {
  id: string
  eventName: string
  category: string
  userId: string | null
  properties: Record<string, unknown>
  context: { platform: string; page?: string; ip?: string }
  createdAt: string
}
export type TrackAlertRule = {
  id: string
  eventName: string
  threshold: number
  windowMinutes: number
  enabled: boolean
  notifyEmail: boolean
  notifyInApp: boolean
  lastTriggeredAt: string | null
  createdAt: string
}

export async function getTrackOverview(session: AdminSession) {
  return request<{
    cards: Array<{ key: string; label: string; value: number; trend: number; category: string }>
    categories: Array<{ name: string; count: number }>
    topEvents: Array<{ eventName: string; count: number }>
  }>(`/admin/track/overview`, { apiBase: session.apiBase, accessToken: session.accessToken })
}

export async function getTrackTimeseries(session: AdminSession, params: {
  eventNames: string[]; range: '1d' | '7d' | '30d' | '90d' | 'all'; metric: 'count' | 'users'
}) {
  const qs = new URLSearchParams({ events: params.eventNames.join(','), range: params.range, metric: params.metric })
  return request<Array<{ date: string; [event: string]: number | string }>>(
    `/admin/track/timeseries?${qs}`, { apiBase: session.apiBase, accessToken: session.accessToken }
  )
}

export async function getTrackTopEvents(session: AdminSession, params: { range: '1d' | '7d' | '30d'; limit?: number }) {
  const qs = new URLSearchParams({ range: params.range, limit: String(params.limit ?? 10) })
  return request<Array<{ eventName: string; count: number; category: string }>>(
    `/admin/track/top-events?${qs}`, { apiBase: session.apiBase, accessToken: session.accessToken }
  )
}

export async function getTrackAlerts(session: AdminSession) {
  return request<TrackAlertRule[]>(`/admin/track/alerts`, { apiBase: session.apiBase, accessToken: session.accessToken })
}

export async function createTrackAlert(session: AdminSession, body: {
  eventName: string; threshold: number; windowMinutes: number; notifyEmail?: boolean; notifyInApp?: boolean
}) {
  return request<TrackAlertRule>(`/admin/track/alerts`, { apiBase: session.apiBase, accessToken: session.accessToken, method: 'POST', body: JSON.stringify(body) })
}

export async function updateTrackAlert(session: AdminSession, id: string, body: Partial<{
  threshold: number; windowMinutes: number; enabled: boolean; notifyEmail: boolean; notifyInApp: boolean
}>) {
  return request<TrackAlertRule>(`/admin/track/alerts/${id}`, { apiBase: session.apiBase, accessToken: session.accessToken, method: 'PATCH', body: JSON.stringify(body) })
}

export async function deleteTrackAlert(session: AdminSession, id: string) {
  return request<{ ok: boolean }>(`/admin/track/alerts/${id}`, { apiBase: session.apiBase, accessToken: session.accessToken, method: 'DELETE' })
}

export async function getTrackEvents(session: AdminSession, params: {
  page?: number; pageSize?: number; eventName?: string; category?: string; userId?: string; startDate?: string; endDate?: string
}) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined) qs.set(k, String(v)) })
  return request<{ items: TrackEventItem[]; total: number; hasMore: boolean }>(
    `/admin/track/events?${qs}`, { apiBase: session.apiBase, accessToken: session.accessToken }
  )
}

export async function getTrackRules(session: AdminSession) {
  return request<any[]>(`/admin/track/rules`, { apiBase: session.apiBase, accessToken: session.accessToken })
}

export async function updateTrackRule(session: AdminSession, ruleId: string, body: { enabled?: boolean; sampleRate?: number; retentionDays?: number }) {
  return request<any>(`/admin/track/rules/${ruleId}`, { apiBase: session.apiBase, accessToken: session.accessToken, method: 'PATCH', body: JSON.stringify(body) })
}

export async function getTrackRealtimeStream(session: AdminSession, limit = 50) {
  return request<TrackEventItem[]>(`/admin/track/realtime?limit=${limit}`, { apiBase: session.apiBase, accessToken: session.accessToken })
}

export async function seedTrackRules(session: AdminSession) {
  return request<{ seeded: number }>(`/admin/track/rules/seed`, { apiBase: session.apiBase, accessToken: session.accessToken, method: 'POST' })
}

/* ===== AI 工具管理 ===== */

export type AdminTool = {
  id: string
  name: string
  slug: string
  tagline?: string
  description: string
  category: string
  pricing: 'free' | 'freemium' | 'paid'
  url: string
  icon?: string
  cover?: string
  tags: string[]
  status: 'pending' | 'published' | 'paused' | 'rejected'
  stars: number
  reviewsCount: number
  createdAt: string
  updatedAt: string
  // 详情页内容字段
  introHeading?: string
  introParagraphs: string[]
  features: Array<{ icon: string; label: string }>
  featureBullets: string[]
  plans: Array<{ name: string; price: string; desc: string; highlight?: boolean }>
  usageSections: Array<{ title: string; body: string }>
  codeExample?: string
  faqItems: Array<{ q: string; a: string }>
  quickLinks: Array<{ icon: string; label: string; url?: string }>
  tutorials: Array<{ id: string; sourceType: 'post' | 'video' | 'column'; sourceId: string; sortOrder: number }>
}

export type TutorialSearchItem = {
  id: string
  type: 'post' | 'video' | 'column'
  title: string
  cover?: string | null
  author?: string
  tags?: string[]
}

/** 新增 AI 工具 */
export async function createAdminTool(session: AdminSession, data: {
  name: string; slug?: string; tagline?: string; description: string
  category: string; pricing: string; url: string; icon?: string; cover?: string
  tags: string[]; status: string
  introHeading?: string; introParagraphs?: string[]
  features?: Array<{ icon: string; label: string }>
  featureBullets?: string[]
  plans?: Array<{ name: string; price: string; desc: string; highlight?: boolean }>
  usageSections?: Array<{ title: string; body: string }>
  codeExample?: string
  faqItems?: Array<{ q: string; a: string }>
  quickLinks?: Array<{ icon: string; label: string; url?: string }>
  tutorials: Array<{ sourceType: string; sourceId: string; sortOrder: number }>
}): Promise<{ tool: AdminTool }> {
  return request('/admin/tools', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(data),
  })
}

/** 更新 AI 工具 */
export async function updateAdminTool(session: AdminSession, id: string, data: Partial<{
  name: string; slug: string; tagline: string; description: string
  category: string; pricing: string; url: string; icon: string | null; cover: string | null
  tags: string[]; status: string
  introHeading: string | null; introParagraphs: string[]
  features: Array<{ icon: string; label: string }>
  featureBullets: string[]
  plans: Array<{ name: string; price: string; desc: string; highlight?: boolean }>
  usageSections: Array<{ title: string; body: string }>
  codeExample: string | null
  faqItems: Array<{ q: string; a: string }>
  quickLinks: Array<{ icon: string; label: string; url?: string }>
  tutorials: Array<{ sourceType: string; sourceId: string; sortOrder: number }>
}>): Promise<{ tool: AdminTool }> {
  return request(`/admin/tools/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

/** 删除 AI 工具 */
export async function deleteAdminTool(session: AdminSession, id: string): Promise<{ ok: boolean }> {
  return request(`/admin/tools/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'DELETE',
  })
}

/** 搜索已审核的帖子/视频/专栏（用于关联教程选择器） */
export async function searchTutorials(
  session: AdminSession,
  params: { keyword?: string; type?: 'post' | 'video' | 'column' | 'all'; pageSize?: number }
): Promise<{ items: TutorialSearchItem[] }> {
  const { keyword = '', type = 'all', pageSize = 20 } = params
  let url = `/admin/tools/tutorial-search?type=${type}&pageSize=${pageSize}`
  if (keyword) url += `&keyword=${encodeURIComponent(keyword)}`
  return request(url, { apiBase: session.apiBase, accessToken: session.accessToken })
}

/** 获取工具的关联教程详情 */
export async function getToolTutorials(session: AdminSession, toolId: string): Promise<{ items: any[] }> {
  return request(`/admin/tools/${toolId}/tutorials`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

// ============================================================
// 模型市场管理 API
// ============================================================

export type AdminMarketModel = {
  id: string
  modelKey: string
  provider: string
  vendor?: string | null
  modelType: string
  name: string
  description: string
  inputPriceCny: number
  outputPriceCny: number
  platformFeeRate: number
  inputPriceText: string
  outputPriceText: string
  contextWindow: string
  latencyText: string
  successRateText: string
  maxOutputText: string
  rating: number
  ratingCount: number
  capabilityTags: string[]
  useCases: string[]
  modalities: string[]
  trainingCutoff?: string | null
  rpmLimitText?: string | null
  tpmLimitText?: string | null
  concurrencyText?: string | null
  featureSupportText?: string | null
  communityReview?: { author: string; content: string; ageLabel: string } | null
  status: 'connected' | 'available' | 'preview' | 'offline'
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export async function getMarketModels(
  session: AdminSession,
  params: { page?: number; pageSize?: number; query?: string; status?: string; provider?: string; modelType?: string } = {}
) {
  const { page = 1, pageSize = 50, query, status = 'all', provider, modelType } = params
  const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), status })
  if (query) qs.set('query', query)
  if (provider) qs.set('provider', provider)
  if (modelType) qs.set('modelType', modelType)
  return request<AdminListResult<AdminMarketModel>>(`/admin/market-models?${qs}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function createMarketModel(session: AdminSession, body: Partial<AdminMarketModel>) {
  return request<AdminMarketModel>('/admin/market-models', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function updateMarketModel(session: AdminSession, id: string, body: Partial<AdminMarketModel>) {
  return request<AdminMarketModel>(`/admin/market-models/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export async function toggleMarketModelStatus(
  session: AdminSession,
  id: string,
  status: 'connected' | 'available' | 'preview' | 'offline'
) {
  return request<AdminMarketModel>(`/admin/market-models/${id}/toggle-status`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ status }),
  })
}

export async function deleteMarketModel(session: AdminSession, id: string) {
  return request<{ ok: boolean }>(`/admin/market-models/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'DELETE',
  })
}

export async function seedMarketModels(session: AdminSession) {
  return request<{ ok: boolean; seeded: number; message: string }>('/admin/market-models/seed', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
  })
}

// ===== 内容审核 API =====
export interface ReviewQueueItem {
  id: string
  contentType: 'post' | 'video' | 'column' | 'service' | 'idea' | 'model' | 'dataset' | 'skill' | 'mcp' | 'tool'
  title: string
  excerpt?: string
  description?: string
  cover?: string
  type?: string
  reviewStatus: string
  reviewNote?: string
  publishedWithSuggestion?: boolean
  createdAt: string
  updatedAt: string
  tags?: string[]
  duration?: number
  pricing?: string
  category?: string
  price?: number
  slug?: string
  previewUrl: string
  author: { id: string; username: string; nickname?: string; avatar?: string }
}

export interface ReviewQueueResponse {
  items: ReviewQueueItem[]
  total: number
  page?: number
  pageSize?: number
  hasMore?: boolean
  stats: { post: number; video: number; column: number; service: number; idea: number; model: number; dataset: number; skill: number; mcp: number; tool: number; total: number }
}

export async function getReviewQueue(
  session: AdminSession,
  params: { type?: string; status?: string; page?: number; limit?: number; keyword?: string }
) {
  const qs = new URLSearchParams()
  if (params.type) qs.set('type', params.type)
  if (params.status) qs.set('status', params.status)
  if (params.page) qs.set('page', String(params.page))
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.keyword) qs.set('keyword', params.keyword)
  return request<ReviewQueueResponse>(`/admin/review/queue?${qs}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function submitReview(
  session: AdminSession,
  contentType: string,
  id: string,
  action: 'approve' | 'suggest' | 'reject',
  note?: string
) {
  return request<{ ok: boolean; action: string }>(`/admin/review/${contentType}/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({ action, note }),
  })
}

export async function publishWithSuggestion(session: AdminSession, contentType: string, id: string) {
  return request<{ ok: boolean }>(`/admin/review/${contentType}/${id}/publish-with-suggestion`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
  })
}

/** 审核预览 — 获取待审核内容的完整详情 */
export async function getReviewPreview(session: AdminSession, contentType: string, id: string) {
  return request<Record<string, any>>(`/admin/review/preview/${contentType}/${id}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}
