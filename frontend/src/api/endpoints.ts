import { apiDelete, apiGet, apiPost, apiPut } from './client'
import type {
  AiAvailableModel, AiChatResponse, AiGhostResponse, AiMessage, AiRouteResolution, AiScene,
  AuthLoginPayload, AuthRegisterPayload, LoginResponse, UserProfile,
  Post, PostListQuery, PaginatedResult, Comment, Note, NoteAttachment, NoteFolder, NoteSearchResult, Model, Dataset,
  Tool, Video, LearnTrack, LearnNode, SkillCard, McpServer, Service, SearchResponse,
  WalletBalance, Transaction, PublishPayload, NotificationItem, InboxBootstrap, InboxSummary, DmThread, DmMessage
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
  uploadAttachmentFile: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiPost<{ id: string; url: string; size: number }>('/uploads', fd)
  },
  list: () => apiGet<Note[]>('/notes'),
  detail: (id: string) => apiGet<Note>(`/notes/${id}`),
  create: (body: Partial<Note>) => apiPost<Note>('/notes', body),
  update: (id: string, body: Partial<Note>) => apiPut<Note>(`/notes/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/notes/${id}`),
  reorder: (body: { noteId: string; targetFolderId: string | null; targetIndex: number }) =>
    apiPost<{ ok: boolean }>('/notes/reorder', body),
  listFolders: () => apiGet<NoteFolder[]>('/note-folders'),
  createFolder: (body: Partial<NoteFolder>) => apiPost<NoteFolder>('/note-folders', body),
  updateFolder: (id: string, body: Partial<NoteFolder>) => apiPut<NoteFolder>(`/note-folders/${id}`, body),
  removeFolder: (id: string) => apiDelete<void>(`/note-folders/${id}`),
  reorderFolder: (body: { folderId: string; targetParentId: string | null; targetIndex: number }) =>
    apiPost<{ ok: boolean }>('/note-folders/reorder', body),
  addAttachment: (id: string, body: { uploadId: string; kind?: NoteAttachment['kind']; orderIndex?: number }) =>
    apiPost<NoteAttachment>(`/notes/${id}/attachments`, body),
  removeAttachment: (id: string, attachmentId: string) => apiDelete<void>(`/notes/${id}/attachments/${attachmentId}`),
  publish: (id: string, body: {
    title?: string
    excerpt?: string
    cover?: string | null
    tags?: string[]
    type?: 'article' | 'video' | 'question' | 'announcement'
    category?: string
    visibility?: 'public' | 'unlisted' | 'private'
  } = {}) => apiPost<{
    ok: boolean
    postId: string
    postUrl: string
    publishLink: NonNullable<Note['publishLinks']>[number]
  }>(`/notes/${id}/publish`, body),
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
  global: (q: string, scope?: string) => apiGet<SearchResponse>('/search', { q, scope }),
  suggestions: (q: string) => apiGet<{ suggestions: string[] }>('/search/suggestions', { q })
}

// -------- Services --------
export const ServiceApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Service>>('/services', q),
  detail: (id: string) => apiGet<Service>(`/services/${id}`)
}

// -------- Notifications / Inbox --------
export const NotificationApi = {
  list: () => apiGet<NotificationItem[]>('/notifications'),
  markRead: (id: string) => apiPost<{ ok: boolean; summary: InboxSummary }>(`/notifications/${id}/read`),
  markAllRead: () => apiPost<{ ok: boolean; summary: InboxSummary }>('/notifications/read-all')
}

export const InboxApi = {
  bootstrap: (take = 40) => apiGet<InboxBootstrap>('/inbox/bootstrap', { take }),
  summary: () => apiGet<InboxSummary>('/inbox/summary'),
  notifications: (take = 60) => apiGet<NotificationItem[]>('/inbox/notifications', { take }),
  dmThreads: (take = 40) => apiGet<DmThread[]>('/inbox/dm/threads', { take }),
  dmMessages: (peerId: string, take = 50) => apiGet<DmMessage[]>(`/inbox/dm/threads/${peerId}/messages`, { take }),
  sendDm: (peerId: string, content: string) => apiPost<{ message: DmMessage; thread: DmThread; summary: InboxSummary }>(`/inbox/dm/threads/${peerId}/messages`, { content }),
  markDmThreadRead: (peerId: string) => apiPost<{ ok: boolean; summary: InboxSummary }>(`/inbox/dm/threads/${peerId}/read`)
}

// -------- AI proxy --------
export const AiApi = {
  chat: (messages: AiMessage[], model = 'deepseek-v3', scene: AiScene = 'chat') =>
    apiPost<AiChatResponse>('/ai/chat', { messages, model, scene }),
  completeGhost: (prefix: string, suffix: string, context?: string) =>
    apiPost<AiGhostResponse>('/ai/ghost', { prefix, suffix, context }),
  models: () => apiGet<{ items: AiAvailableModel[] }>('/ai/models'),
  recommendRoute: (prompt: string, scene: AiScene = 'chat') =>
    apiGet<{ route: AiRouteResolution }>('/ai/route/recommend', { prompt, scene }),
  streamUrl: () => `${(import.meta.env.VITE_API_BASE || '/api')}/ai/chat/stream`
}
