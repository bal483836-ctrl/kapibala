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

export async function reviewPost(session: AdminSession, postId: string, action: 'approve' | 'takedown' | 'restore' | 'feature' | 'unfeature' | 'hide' | 'publish', reason?: string) {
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

export async function reviewResource(session: AdminSession, type: string, resourceId: string, action: 'approve' | 'reject' | 'pause' | 'publish', reason?: string) {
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

/* ===== 公告管理（公告 = type=announcement 的帖子） ===== */
export async function getAnnouncements(session: AdminSession, params: { page?: number; pageSize?: number; status?: string } = {}) {
  const { page = 1, pageSize = 20, status = 'all' } = params
  // 使用管理员接口，支持按 type=announcement 过滤
  return getPosts(session, { page, pageSize, status, type: 'announcement' })
}

export async function createAnnouncement(session: AdminSession, body: { title: string; content: string; visibility?: 'public' | 'unlisted' | 'private' }) {
  // 使用管理员身份创建公告（绕过作者校验）
  return request<any>('/posts', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'POST',
    body: JSON.stringify({
      title: body.title,
      contentMarkdown: body.content,
      excerpt: body.content.replace(/[#*_`>]/g, '').slice(0, 180),
      type: 'announcement',
      visibility: body.visibility || 'public',
      tags: ['公告'],
    }),
  })
}

export async function updateAnnouncement(session: AdminSession, postId: string, body: { title?: string; content?: string; visibility?: 'public' | 'unlisted' | 'private' }) {
  // 使用管理员 review 接口更新公告，避免作者校验失败
  const actions: any = {}
  if (body.visibility === 'public') {
    // 发布：调用 review publish
    return reviewPost(session, postId, 'publish', '公告发布')
  }
  if (body.visibility === 'private') {
    // 转为草稿：调用 review hide
    return reviewPost(session, postId, 'hide', '转为草稿')
  }
  // 更新内容：直接用管理员权限 PUT
  const data: any = {}
  if (body.title !== undefined) data.title = body.title
  if (body.content !== undefined) {
    data.contentMarkdown = body.content
    data.excerpt = body.content.replace(/[#*_`>]/g, '').slice(0, 180)
  }
  if (Object.keys(data).length === 0) return { ok: true }
  // 直接用管理员 token 更新（管理员是作者）
  return request<any>(`/posts/${postId}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteAnnouncement(session: AdminSession, postId: string) {
  // 使用 takedown 软删除（设 deletedAt）
  return reviewPost(session, postId, 'takedown', '管理员删除公告')
}

/** 定时发布公告：先创建为 private 草稿，前端定时器到时后自动调 publishScheduledAnnouncement */
export async function scheduleAnnouncement(session: AdminSession, body: { title: string; content: string; scheduledAt: string }) {
  return createAnnouncement(session, { title: body.title, content: body.content, visibility: 'private' })
}

/** 将草稿公告发布（调用 review publish 接口） */
export async function publishScheduledAnnouncement(session: AdminSession, postId: string) {
  return reviewPost(session, postId, 'publish', '定时自动发布')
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

/* ===== 管理员资料 ===== */
/** 更新管理员昵称和头像（复用 PUT /users/me） */
export async function updateAdminProfile(session: AdminSession, body: { nickname?: string; avatar?: string }) {
  return request<any>('/users/me', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

/** 上传管理员头像文件（POST /users/me/avatar，multipart） */
export async function uploadAdminAvatar(session: AdminSession, file: File): Promise<{ url: string }> {
  const formData = new FormData()
  formData.append('file', file)
  const base = session.apiBase
  const response = await fetch(`${base}/users/me/avatar`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
    },
    body: formData,
  })
  const text = await response.text()
  let payload: any = null
  try { payload = JSON.parse(text) } catch { /* ignore */ }
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `上传失败：${response.status}`)
  }
  return payload as { url: string }
}
