/*
Design reminder — 黑曜作战室：这个文件服务于一个低亮度、强控制感的后台系统。
API 设计要像指挥台信号总线：统一入口、明确错误、结构稳定、便于批处理与状态追踪。
*/

export const DEFAULT_API_BASE = 'https://4000-ifaj0jru1pk3qw9vinwxf-c25e37c4.us1.manus.computer/api'

export type AdminSession = {
  apiBase: string
  accessToken: string
  user: {
    id: string
    username: string
    nickname: string
    role: string
  }
}

export type AdminListResult<T> = {
  total: number
  page: number
  pageSize: number
  hasMore: boolean
  items: T[]
}

async function request<T>(path: string, options: RequestInit & { apiBase?: string; accessToken?: string } = {}): Promise<T> {
  const { apiBase = DEFAULT_API_BASE, accessToken, headers, ...rest } = options
  const response = await fetch(`${apiBase}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(headers || {}),
    },
  })

  const text = await response.text()
  const payload = text ? JSON.parse(text) : null
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `请求失败：${response.status}`)
  }
  return payload as T
}

export async function loginAdmin(input: { apiBase?: string; username: string; password: string }) {
  const result = await request<{ accessToken: string; user: AdminSession['user'] }>('/auth/login', {
    apiBase: input.apiBase,
    method: 'POST',
    body: JSON.stringify({ method: 'password', username: input.username, password: input.password }),
  })

  return {
    apiBase: input.apiBase || DEFAULT_API_BASE,
    accessToken: result.accessToken,
    user: result.user,
  } satisfies AdminSession
}

export async function getAdminMe(session: AdminSession) {
  return request<AdminSession['user'] & Record<string, unknown>>('/auth/me', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getOverview(session: AdminSession) {
  return request<any>('/admin/overview?days=7', {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getUsers(session: AdminSession, query = '') {
  const url = `/admin/users?page=1&pageSize=24${query ? `&query=${encodeURIComponent(query)}` : ''}`
  return request<AdminListResult<any>>(url, {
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

export async function getPosts(session: AdminSession, query = '', status = 'all') {
  const url = `/admin/content/posts?page=1&pageSize=18&status=${status}${query ? `&query=${encodeURIComponent(query)}` : ''}`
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

export async function getNotes(session: AdminSession, query = '', status = 'all') {
  const url = `/admin/content/notes?page=1&pageSize=18&status=${status}${query ? `&query=${encodeURIComponent(query)}` : ''}`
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

export async function getResources(session: AdminSession, query = '', type = 'all', status = 'all') {
  const url = `/admin/content/resources?page=1&pageSize=18&type=${type}&status=${status}${query ? `&query=${encodeURIComponent(query)}` : ''}`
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

export async function getReports(session: AdminSession, query = '', status = 'all', targetType = 'all') {
  const url = `/admin/reports?page=1&pageSize=18&status=${status}&targetType=${targetType}${query ? `&query=${encodeURIComponent(query)}` : ''}`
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

export async function getVerifications(session: AdminSession, status = 'all') {
  return request<AdminListResult<any>>(`/admin/finance/verifications?page=1&pageSize=16&status=${status}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getBankAccounts(session: AdminSession, status = 'all') {
  return request<AdminListResult<any>>(`/admin/finance/bank-accounts?page=1&pageSize=16&status=${status}`, {
    apiBase: session.apiBase,
    accessToken: session.accessToken,
  })
}

export async function getWithdrawals(session: AdminSession, status = 'all') {
  return request<AdminListResult<any> & { totalAmount: number }>(`/admin/finance/withdrawals?page=1&pageSize=16&status=${status}`, {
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

export async function getOrders(session: AdminSession, status = 'all') {
  return request<AdminListResult<any>>(`/admin/orders?page=1&pageSize=16&status=${status}`, {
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

export async function getAuditLogs(session: AdminSession) {
  return request<AdminListResult<any>>('/admin/system/logs?page=1&pageSize=18', {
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
