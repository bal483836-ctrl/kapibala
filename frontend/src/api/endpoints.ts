import { apiDelete, apiGet, apiPost, apiPut } from './client'
import type {
  AuthLoginPayload, AuthRegisterPayload, LoginResponse, UserProfile,
  Post, PostListQuery, PaginatedResult, Comment, Note, Model, Dataset,
  Tool, Video, LearnTrack, LearnNode, SkillCard, McpServer,
  WalletBalance, Transaction, PublishPayload, NotificationItem
} from '@/types'

// -------- Auth --------
export const AuthApi = {
  login: (body: AuthLoginPayload) => apiPost<LoginResponse>('/auth/login', body),
  register: (body: AuthRegisterPayload) => apiPost<LoginResponse>('/auth/register', body),
  sendSms: (phone: string) => apiPost<{ ok: boolean }>('/auth/sms', { phone }),
  me: () => apiGet<UserProfile>('/auth/me'),
  logout: () => apiPost<void>('/auth/logout'),
  refresh: () => apiPost<{ accessToken: string }>('/auth/refresh'),
  oauthUrl: (provider: 'wechat' | 'qq' | 'google' | 'github') => apiGet<{ url: string }>(`/auth/oauth/${provider}/url`),
  bindMethod: (method: string, token: string) => apiPost('/auth/bind', { method, token })
}

// -------- Users --------
export const UserApi = {
  profile: (id: string) => apiGet<UserProfile>(`/users/${id}`),
  follow: (id: string) => apiPost<{ following: boolean }>(`/users/${id}/follow`),
  update: (body: Partial<UserProfile>) => apiPut<UserProfile>('/users/me', body),
  uploadAvatar: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiPost<{ url: string }>('/users/me/avatar', fd)
  }
}

// -------- Posts (plaza / home / author) --------
export const PostApi = {
  list: (q: PostListQuery) => apiGet<PaginatedResult<Post>>('/posts', q as Record<string, unknown>),
  detail: (id: string) => apiGet<Post>(`/posts/${id}`),
  create: (body: PublishPayload) => apiPost<Post>('/posts', body),
  update: (id: string, body: Partial<PublishPayload>) => apiPut<Post>(`/posts/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/posts/${id}`),
  like: (id: string) => apiPost<{ liked: boolean; likes: number }>(`/posts/${id}/like`),
  bookmark: (id: string) => apiPost<{ bookmarked: boolean }>(`/posts/${id}/bookmark`),
  comments: (id: string) => apiGet<Comment[]>(`/posts/${id}/comments`),
  addComment: (id: string, content: string, parentId?: string) => apiPost<Comment>(`/posts/${id}/comments`, { content, parentId }),
  hot: () => apiGet<Post[]>('/posts/hot'),
  trending: () => apiGet<Array<{ tag: string; count: number }>>('/posts/trending-tags')
}

// -------- Notes --------
export const NoteApi = {
  list: () => apiGet<Note[]>('/notes'),
  detail: (id: string) => apiGet<Note>(`/notes/${id}`),
  create: (body: Partial<Note>) => apiPost<Note>('/notes', body),
  update: (id: string, body: Partial<Note>) => apiPut<Note>(`/notes/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/notes/${id}`),
  ghost: (prompt: string, context: string) => apiPost<{ text: string }>('/ai/ghost', { prompt, context })
}

// -------- Models / Datasets / Tools / Skills / MCP / Video --------
export const ModelApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Model>>('/models', q),
  detail: (id: string) => apiGet<Model>(`/models/${id}`),
  download: (id: string) => apiPost<{ url: string }>(`/models/${id}/download`)
}
export const DatasetApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Dataset>>('/datasets', q),
  detail: (id: string) => apiGet<Dataset>(`/datasets/${id}`)
}
export const ToolApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Tool>>('/tools', q),
  detail: (id: string) => apiGet<Tool>(`/tools/${id}`),
  categories: () => apiGet<Array<{ key: string; name: string; count: number }>>('/tools/categories')
}
export const SkillApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<SkillCard>>('/skills', q),
  detail: (id: string) => apiGet<SkillCard>(`/skills/${id}`)
}
export const McpApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<McpServer>>('/mcp', q),
  detail: (id: string) => apiGet<McpServer>(`/mcp/${id}`)
}
export const VideoApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Video>>('/videos', q),
  detail: (id: string) => apiGet<Video>(`/videos/${id}`)
}

// -------- Learning / Knowledge Tree --------
export const LearnApi = {
  tracks: () => apiGet<LearnTrack[]>('/learn/tracks'),
  track: (id: string) => apiGet<LearnTrack>(`/learn/tracks/${id}`),
  node: (id: string) => apiGet<LearnNode>(`/learn/nodes/${id}`),
  completeNode: (id: string) => apiPost<{ progress: number }>(`/learn/nodes/${id}/complete`)
}

// -------- Wallet / Payment / Subscriptions --------
export const WalletApi = {
  balance: () => apiGet<WalletBalance>('/wallet/balance'),
  history: () => apiGet<Transaction[]>('/wallet/transactions'),
  topup: (amount: number, channel: 'alipay' | 'wechat' | 'stripe') => apiPost<{ payUrl: string; orderId: string }>('/wallet/topup', { amount, channel }),
  withdraw: (amount: number) => apiPost<{ orderId: string }>('/wallet/withdraw', { amount })
}

// -------- Search --------
export const SearchApi = {
  global: (q: string, scope?: string) => apiGet<{
    posts: Post[]; users: UserProfile[]; tools: Tool[]; models: Model[]; datasets: Dataset[]
  }>('/search', { q, scope })
}

// -------- Notifications --------
export const NotificationApi = {
  list: () => apiGet<NotificationItem[]>('/notifications'),
  markRead: (id: string) => apiPost<void>(`/notifications/${id}/read`),
  markAllRead: () => apiPost<void>('/notifications/read-all')
}

// -------- AI proxy --------
export const AiApi = {
  chat: (messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>, model = 'deepseek-v3') =>
    apiPost<{ text: string }>('/ai/chat', { messages, model }),
  completeGhost: (prefix: string, suffix: string, context?: string) =>
    apiPost<{ text: string }>('/ai/ghost', { prefix, suffix, context }),
  streamUrl: () => `${(import.meta.env.VITE_API_BASE || '/api')}/ai/chat/stream`
}
