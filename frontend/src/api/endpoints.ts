import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from './client'

// ── Quiz 客户端载荷类型（M4：仅 short / code 两种）──
export type QuizCodeTestCase = {
  input: string
  expectedOutput: string
  description?: string
  hidden?: boolean
}
export type QuizClientQuestion =
  | { id: string; type: 'short'; prompt: string }
  | { id: string; type: 'code'; prompt: string; language: 'python' | 'javascript'; starterCode: string; testCases: QuizCodeTestCase[] }
export type QuizBreakdownItem = {
  questionId: string
  type: string
  correct: boolean
  partial?: number
  userAnswer: any
  explanation?: string
  referenceAnswer?: string
  testReport?: { total: number; passed: number; failed: number; hiddenPassed: number; hiddenTotal: number }
}

import type {
  AiAvailableModel, AiChatResponse, AiMessage, AiRouteResolution, AiScene,
  AuthLoginPayload, AuthRegisterPayload, LoginResponse, UserProfile,
  Post, PostListQuery, PaginatedResult, Comment, Note, NoteAttachment, NoteFolder, NoteSearchResult, Model, Dataset,
  Tool, Video, LearnTrack, LearnNode, LearnPlanDraft, LearnProposeResponse, SkillCard, McpServer, Service, ServiceOrderDetail, ServiceOrderListResponse, SearchResponse,
  WalletBalance, Transaction, PublishPayload, NotificationItem, InboxBootstrap, InboxSummary, DmThread, DmMessage,
  RewardRecord, RewardTargetType, MessageCenterBootstrap, MessageCenterSummary, ProfileBookmarkItem, ProfileCenterOverview,
  ProfileHistoryItem, ProfileCenterStats, ProfileSubscriptionItem, WalletApiKey, AiUsageOverview,
  ApiCenterOverview, ApiQuotaConfig, ApiRouteConfig, UserVerificationProfile, BankAccountProfile, WithdrawalRequestItem,
  SiteStats
} from '@/types'

// -------- Auth --------
/**
 * 中文：认证相关接口。涵盖登录/注册/短信/会话刷新/OAuth/绑定手机/身份核验/找回密码等。
 */
export const AuthApi = {
  // 中文：账号密码或手机号登录
  login: (body: AuthLoginPayload) => apiPost<LoginResponse>('/auth/login', body),
  // 中文：注册新账号
  register: (body: AuthRegisterPayload) => apiPost<LoginResponse>('/auth/register', body),
  // 中文：发送短信验证码
  sendSms: (phone: string) => apiPost<{ ok: boolean }>('/auth/sms', { phone }),
  // 中文：获取当前登录用户资料
  me: () => apiGet<UserProfile>('/auth/me'),
  // 中文：退出登录
  logout: () => apiPost<void>('/auth/logout'),
  // 中文：刷新访问令牌
  refresh: () => apiPost<{ accessToken: string }>('/auth/refresh'),
  // 中文：获取第三方 OAuth 跳转 URL
  oauthUrl: (provider: 'wechat' | 'qq' | 'google' | 'github') => apiGet<{ url: string }>(`/auth/oauth/${provider}/url`),
  // 中文：绑定第三方登录方式
  bindMethod: (method: string, token: string) => apiPost('/auth/bind', { method, token }),
  // 中文：绑定手机号 - 发送验证码
  bindPhoneSendCode: (phone: string) => apiPost<{ ok: boolean }>('/auth/bind-phone/send-code', { phone }),
  // 中文：绑定手机号 - 验证并绑定
  bindPhoneVerify: (phone: string, code: string) => apiPost<{ ok: boolean; user: UserProfile }>('/auth/bind-phone/verify', { phone, code }),
  // 中文：实名核验 - 发送短信
  identityVerifySendCode: () => apiPost<{ ok: boolean; phoneMasked: string }>('/auth/identity-verify/send-code'),
  // 中文：实名核验 - 提交验证码
  identityVerifyConfirm: (code: string) => apiPost<{ ok: boolean; verified: boolean }>('/auth/identity-verify/confirm', { code }),
  // 中文：修改密码
  changePassword: (body: { oldPassword?: string; newPassword: string; verifyCode: string }) => apiPost<{ ok: boolean }>('/auth/change-password', body),
  // 中文：用户名可用性校验
  checkUsername: (username: string) => apiPost<{ available: boolean; message: string }>('/auth/check-username', { username }),
  // 中文：忘记密码 - 发送验证码
  forgotSendCode: (phone: string) => apiPost<{ ok: boolean }>('/auth/forgot-password/send-code', { phone }),
  // 中文：忘记密码 - 重置密码
  forgotReset: (body: { phone: string; code: string; newPassword: string; confirmPassword: string }) =>
    apiPost<{ ok: boolean }>('/auth/forgot-password/reset', body)
}

// -------- Public site stats --------
/** 中文：站点公共统计数据接口 */
export const SiteApi = {
  // 中文：获取首页统计概览
  stats: () => apiGet<SiteStats>('/site/stats')
}

// -------- Users --------
/** 中文：用户中心相关接口。包含个人主页、关注、收藏、历史、概览统计、头像上传等。 */
export const UserApi = {
  // 中文：他人公开主页
  profile: (id: string) => apiGet<UserProfile>(`/users/${id}`),
  // 中文：当前用户中心概览
  overview: () => apiGet<ProfileCenterOverview>('/users/me/overview'),
  // 中文：关注/取消关注
  follow: (id: string) => apiPost<{ following: boolean }>(`/users/${id}/follow`),
  // 中文：我的关注/粉丝列表
  follows: (tab: 'following' | 'followers' = 'following', take = 50) =>
    apiGet<Array<UserProfile & { followedAt?: string }>>('/users/me/follows', { tab, take }),
  // 中文：我的订阅列表
  subscriptions: (take = 50) => apiGet<ProfileSubscriptionItem[]>('/users/me/subscriptions', { take }),
  // 中文：我的收藏列表
  bookmarks: (take = 20) => apiGet<ProfileBookmarkItem[]>('/users/me/bookmarks', { take }),
  // 中文：浏览/学习/下载历史
  history: (take = 20, tab?: string) => apiGet<ProfileHistoryItem[]>('/users/me/history', { take, tab }),
  // 中文：清空指定 tab 的历史
  clearHistory: (tab: 'all' | 'browse' | 'learn' | 'download' = 'all') =>
    apiDelete<{ ok: boolean; cleared: boolean }>(`/users/me/history?tab=${encodeURIComponent(tab)}`),
  // 中文：我的统计数据
  stats: () => apiGet<ProfileCenterStats>('/users/me/stats'),
  // 中文：更新当前用户资料
  update: (body: Partial<UserProfile>) => apiPut<UserProfile>('/users/me', body),
  // 中文：上传头像
  uploadAvatar: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiPost<{ url: string }>('/users/me/avatar', fd)
  },
  // 中文：我发布的内容聚合（帖子/笔记/视频/Idea 等）
  myContents: (take = 100) => apiGet<{ items: any[]; total: number }>('/users/me/contents', { take }),
  // 中文：他人公开内容聚合
  publicContents: (id: string) => apiGet<{ posts: any[]; ideas: any[]; videos: any[] }>(`/users/${id}/public-contents`)
}

// -------- Posts (plaza / home / author) --------
/** 中文：社区帖子接口（广场/首页/作者页），含 CRUD、点赞收藏、评论、热门趋势等。 */
export const PostApi = {
  // 中文：分页拉取帖子列表
  list: (q: PostListQuery) => apiGet<PaginatedResult<Post>>('/posts', q as Record<string, unknown>),
  // 中文：获取帖子详情
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Post>(`/posts/${id}`, params),
  // 中文：创建新帖子
  create: (body: PublishPayload) => apiPost<Post>('/posts', body),
  // 中文：更新已有帖子
  update: (id: string, body: Partial<PublishPayload>) => apiPut<Post>(`/posts/${id}`, body),
  // 中文：删除帖子
  remove: (id: string) => apiDelete<void>(`/posts/${id}`),
  // 中文：点赞/取消点赞
  like: (id: string) => apiPost<{ liked: boolean; likes: number }>(`/posts/${id}/like`),
  // 中文：收藏/取消收藏
  bookmark: (id: string) => apiPost<{ bookmarked: boolean }>(`/posts/${id}/bookmark`),
  // 中文：获取评论列表
  comments: (id: string) => apiGet<Comment[]>(`/posts/${id}/comments`),
  // 中文：发表评论或回复
  addComment: (id: string, content: string, parentId?: string) => apiPost<Comment>(`/posts/${id}/comments`, { content, parentId }),
  // 中文：热门帖子
  hot: () => apiGet<Post[]>('/posts/hot'),
  // 中文：热门标签趋势
  trending: () => apiGet<Array<{ tag: string; count: number }>>('/posts/trending-tags'),
  // 中文：发布并附带 AI 建议
  publishWithSuggestion: (id: string) => apiPost<{ ok: boolean }>(`/posts/${id}/publish-with-suggestion`)
}

// -------- Notes --------
/** 中文：私人笔记与文件夹接口。支持笔记和文件夹的 CRUD、拖动排序、附件上传、发布为帖子等。 */
export const NoteApi = {
  // 中文：上传笔记附件文件，返回上传记录
  uploadAttachmentFile: (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return apiPost<{ id: string; url: string; size: number }>('/uploads', fd)
  },
  // 中文：我的笔记列表
  list: () => apiGet<Note[]>('/notes'),
  // 中文：笔记详情
  detail: (id: string) => apiGet<Note>(`/notes/${id}`),
  // 中文：新建笔记
  create: (body: Partial<Note>) => apiPost<Note>('/notes', body),
  // 中文：更新笔记内容
  update: (id: string, body: Partial<Note>) => apiPut<Note>(`/notes/${id}`, body),
  // 中文：删除笔记
  remove: (id: string) => apiDelete<void>(`/notes/${id}`),
  // 中文：拖动笔记到指定文件夹与位置
  reorder: (body: { noteId: string; targetFolderId: string | null; targetIndex: number }) =>
    apiPost<{ ok: boolean }>('/notes/reorder', body),
  // 中文：笔记文件夹列表（树形）
  listFolders: () => apiGet<NoteFolder[]>('/note-folders'),
  // 中文：新建文件夹
  createFolder: (body: Partial<NoteFolder>) => apiPost<NoteFolder>('/note-folders', body),
  // 中文：更新文件夹信息
  updateFolder: (id: string, body: Partial<NoteFolder>) => apiPut<NoteFolder>(`/note-folders/${id}`, body),
  // 中文：删除文件夹
  removeFolder: (id: string) => apiDelete<void>(`/note-folders/${id}`),
  // 中文：拖动文件夹到指定父级与位置
  reorderFolder: (body: { folderId: string; targetParentId: string | null; targetIndex: number }) =>
    apiPost<{ ok: boolean }>('/note-folders/reorder', body),
  // 中文：将上传记录挂载为笔记附件
  addAttachment: (id: string, body: { uploadId: string; kind?: NoteAttachment['kind']; orderIndex?: number }) =>
    apiPost<NoteAttachment>(`/notes/${id}/attachments`, body),
  // 中文：移除笔记的某个附件
  removeAttachment: (id: string, attachmentId: string) => apiDelete<void>(`/notes/${id}/attachments/${attachmentId}`),
  // 中文：将笔记发布为社区帖子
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
  }>(`/notes/${id}/publish`, body)
}

// -------- Models / Datasets / Tools / Skills / MCP / Video --------
/** 中文：AI 模型仓库接口（列表/详情/下载/点赞）。 */
export const ModelApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Model>>('/models', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Model>(`/models/${id}`, params),
  create: (body: { name: string; displayName: string; description: string; parameters?: string; context?: string; modality?: string; license?: string; repoUrl?: string; tags?: string[] }) => apiPost<{ id: string }>('/models', body),
  download: (id: string) => apiPost<{ url: string }>(`/models/${id}/download`),
  like: (id: string) => apiPost<{ liked: boolean }>(`/models/${id}/like`)
}
/** 中文：数据集仓库接口（列表/详情/创建/点赞）。 */
export const DatasetApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Dataset>>('/datasets', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Dataset>(`/datasets/${id}`, params),
  create: (body: { name: string; description: string; size?: string; format?: string; license?: string; tags?: string[] }) => apiPost<{ id: string }>('/datasets', body),
  like: (id: string) => apiPost<{ liked: boolean }>(`/datasets/${id}/like`)
}
/** 中文：工具市场接口（列表/详情/分类/评价/收藏）。 */
export const ToolApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Tool>>('/tools', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Tool>(`/tools/${id}`, params),
  reviews: (id: string) => apiGet<{ summary: Tool['reviewSummary']; items: Tool['reviewsList'] }>(`/tools/${id}/reviews`),
  create: (body: { name: string; slug: string; tagline?: string; description: string; category?: string; pricing?: string; url?: string; tags?: string[]; cover?: string; icon?: string }) => apiPost<{ id: string }>('/tools', body),
  categories: () => apiGet<Array<{ key: string; name: string; count: number }>>('/tools/categories'),
  star: (id: string) => apiPost<{ starred: boolean }>(`/tools/${id}/star`),
  submitReview: (id: string, body: { rating: number; content: string }) => apiPost<{ summary: Tool['reviewSummary']; items: Tool['reviewsList'] }>(`/tools/${id}/reviews`, body)
}
/** 中文：技能（Prompt 模板）接口。 */
export const SkillApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<SkillCard>>('/skills', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<SkillCard>(`/skills/${id}`, params),
  create: (body: { name: string; description: string; category?: string; prompt: string; examples?: string[]; tags?: string[] }) => apiPost<{ id: string }>('/skills', body),
  like: (id: string) => apiPost<{ liked: boolean }>(`/skills/${id}/like`),
  use: (id: string) => apiPost<{ prompt?: string; examples?: string[] }>(`/skills/${id}/use`)
}
/** 中文：MCP（Model Context Protocol）服务器接口。 */
export const McpApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<McpServer>>('/mcp', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<McpServer>(`/mcp/${id}`, params),
  create: (body: { name: string; slug: string; description: string; url: string; capabilities?: string[]; tags?: string[] }) => apiPost<{ id: string }>('/mcp', body)
}
export interface DanmakuItem {
  id: string
  content: string
  time: number
  color: string
  type: 'scroll' | 'top' | 'bottom'
  userId: string
  createdAt: string
}
export interface VideoCommentItem {
  id: string
  videoId: string
  authorId: string
  parentId: string | null
  content: string
  likesCount: number
  createdAt: string
  author: { id: string; nickname: string; avatar?: string | null; avatarColor?: string | null }
  replies?: VideoCommentItem[]
}
/** 中文：视频接口，包含列表/详情/点赞/弹幕/评论/AI 章节等。 */
export const VideoApi = {
  // 中文：分页视频列表
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Video>>('/videos', q),
  // 中文：视频详情
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Video>(`/videos/${id}`, params),
  // 中文：发布新视频
  create: (body: { title: string; description?: string; cover?: string; playUrl?: string; duration?: number; tags?: string[]; columnId?: string }) => apiPost<{ id: string }>('/videos', body),
  // 中文：点赞/取消点赞
  like: (id: string) => apiPost<{ liked: boolean }>(`/videos/${id}/like`),
  // 中文：上报观看次数
  view: (id: string) => apiPost<{ counted: boolean }>(`/videos/${id}/view`),
  // 中文：更新视频章节/描述/标签
  update: (id: string, body: { chapters?: { time: number; title: string }[]; description?: string; tags?: string[] }) =>
    apiPatch<{ id: string; chapters: any; description: string | null; tags: string[] }>(`/videos/${id}`, body),
  // 中文：AI 自动生成视频章节
  aiChapters: (id: string) =>
    apiPost<{ chapters: { time: number; title: string }[]; suggested: boolean }>(`/videos/${id}/ai-chapters`),
  // 中文：拉取弹幕列表
  danmaku: (id: string) =>
    apiGet<{ items: DanmakuItem[] }>(`/videos/${id}/danmaku`),
  // 中文：发送弹幕
  sendDanmaku: (id: string, body: { content: string; time: number; color?: string; type?: 'scroll' | 'top' | 'bottom' }) =>
    apiPost<DanmakuItem>(`/videos/${id}/danmaku`, body),
  // 中文：删除自己的弹幕
  deleteDanmaku: (id: string, dmId: string) =>
    apiDelete<{ deleted: boolean }>(`/videos/${id}/danmaku/${dmId}`),
  // 中文：获取相关视频推荐
  related: (id: string, limit = 8) => apiGet<{ items: any[] }>(`/videos/${id}/related`, { limit }),
  // 中文：分页评论列表
  comments: (id: string, q: Record<string, unknown> = {}) => apiGet<PaginatedResult<VideoCommentItem>>(`/videos/${id}/comments`, q),
  // 中文：发表视频评论或回复
  postComment: (id: string, body: { content: string; parentId?: string }) => apiPost<VideoCommentItem>(`/videos/${id}/comments`, body),
  // 中文：删除评论
  deleteComment: (id: string, commentId: string) => apiDelete<{ deleted: boolean }>(`/videos/${id}/comments/${commentId}`)
}
export interface IdeaCommentAuthor {
  id: string
  nickname: string
  username?: string
  avatar?: string | null
}

export interface IdeaCommentItem {
  id: string
  ideaId: string
  parentId?: string | null
  content: string
  likes: number
  isLiked: boolean
  createdAt: string
  author: IdeaCommentAuthor | null
  replies?: IdeaCommentItem[]
}

/** 中文：Idea / AI App 接口。包含 CRUD、点赞收藏、Fork、评论、运行时容器控制等。 */
export const IdeaApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<any>>('/ideas', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<any>(`/ideas/${id}`, params),
  categories: () => apiGet<Array<{ key: string; name: string; count: number }>>('/ideas/categories'),
  create: (body: {
    name: string; slug?: string; tagline?: string; description: string;
    category?: string; tags?: string[]; sdk?: string; embedUrl?: string;
    repoUrl?: string; cover?: string; icon?: string; license?: string;
    hardware?: string; introHeading?: string; introParagraphs?: string[];
    features?: any; usageSections?: any;
    // App 运行配置
    appMode?: string; externalUrl?: string; codeArchiveUrl?: string;
    codeSize?: number; entryFile?: string; runtimeVersion?: string;
    containerPort?: number; containerMemory?: number; containerCpu?: number;
    containerEnv?: Array<{ key: string; value: string }>;
  }) => apiPost<{ id: string; slug: string }>('/ideas', body),
  like: (id: string) => apiPost<{ liked: boolean; likes: number }>(`/ideas/${id}/like`),
  bookmark: (id: string) => apiPost<{ bookmarked: boolean }>(`/ideas/${id}/bookmark`),
  fork: (id: string) => apiPost<{ id: string; slug: string }>(`/ideas/${id}/fork`),
  comments: (id: string) => apiGet<IdeaCommentItem[]>(`/ideas/${id}/comments`),
  addComment: (id: string, content: string, parentId?: string) =>
    apiPost<IdeaCommentItem>(`/ideas/${id}/comments`, { content, parentId }),
  likeComment: (ideaId: string, commentId: string) =>
    apiPost<{ liked: boolean; likes: number }>(`/ideas/${ideaId}/comments/${commentId}/like`),
  publishWithSuggestion: (id: string) => apiPost<{ ok: boolean }>(`/ideas/${id}/publish-with-suggestion`),
  // App Runtime API
  getRuntime: (id: string) => apiGet<{
    mode: string; status: string; buildStatus: string; url: string | null;
    containerId: string | null; memory: number | null; cpu: number | null;
    port: number | null; lastDeployed: string | null;
  }>(`/ideas/${id}/runtime`),
  getAppUrl: (id: string) => apiGet<{ url: string | null; mode: string; status: string }>(`/ideas/${id}/app-url`),
  getBuildLogs: (id: string) => apiGet<{ logs: string; buildStatus: string }>(`/ideas/${id}/build-logs`),
  triggerBuild: (id: string) => apiPost<{ success: boolean; containerId?: string; containerUrl?: string; logs: string; error?: string }>(`/ideas/${id}/build`),
  stopContainer: (id: string) => apiPost<{ success: boolean; message: string }>(`/ideas/${id}/stop`),
  restartContainer: (id: string) => apiPost<{ success: boolean; message: string }>(`/ideas/${id}/restart`),
  pauseContainer: (id: string) => apiPost<{ success: boolean; message: string }>(`/ideas/${id}/pause`),
  resumeContainer: (id: string) => apiPost<{ success: boolean; message: string }>(`/ideas/${id}/resume`),
  updateAppConfig: (id: string, body: {
    appMode?: string; externalUrl?: string; codeArchiveUrl?: string;
    codeSize?: number; entryFile?: string; runtimeVersion?: string;
    containerPort?: number; containerMemory?: number; containerCpu?: number;
    containerEnv?: Array<{ key: string; value: string }>;
  }) => apiPatch<{ ok: boolean }>(`/ideas/${id}/app-config`, body),
}

// -------- Learning / Knowledge Tree --------
// ── CodeEnv（右侧 IDE 编程环境） ──
export type CodeEnvPreset = {
  id: string
  slug: string
  name: string
  language: string
  description: string
  runtimeMode: string
  starterFiles: Array<{ filename: string; content: string }>
  dependencies: Array<{ name: string; version?: string }>
  tags: string[]
  topicHints: string[]
  iconEmoji?: string | null
  enabled: boolean
  builtin: boolean
  orderIndex: number
}
/** 中文：代码学习环境接口。提供预设语言模板、运行代码、AI 错误解析等。 */
export const CodeEnvApi = {
  listPresets: (language?: string) =>
    apiGet<{ items: CodeEnvPreset[] }>(`/code-env/presets${language ? `?language=${encodeURIComponent(language)}` : ''}`),
  selectPreset: (body: { nodeId?: string; hint?: string }) =>
    apiPost<{ preset: CodeEnvPreset; reason: string }>('/code-env/select', body),
  run: (body: {
    language: string
    code: string
    files?: Array<{ filename: string; content: string }>
    stdin?: string
    nodeId?: string
  }) => apiPost<{
    forwardToClient: boolean
    runner: string
    executed?: boolean
    stdout?: string
    stderr?: string
    exitCode?: number | null
    compileOutput?: string
    timedOut?: boolean
    message?: string
    hint?: string
  }>('/code-env/run', body),
  explainError: (body: { language: string; code: string; errorOutput: string; nodeContext?: string }) =>
    apiPost<{ explanation: string }>('/code-env/explain-error', body)
}

/** 中文：学习路径接口。涵盖学习树/节点/AI 生成路线/测验/互动 Widget/推荐等。 */
export const LearnApi = {
  tracks: () => apiGet<LearnTrack[]>('/learn/tracks'),
  track: (id: string) => apiGet<LearnTrack>(`/learn/tracks/${id}`),
  node: (id: string) => apiGet<LearnNode>(`/learn/nodes/${id}`),
  generateTrack: (prompt: string) => apiPost<{ track: LearnTrack; route: string }>('/learn/tracks/generate', { prompt }),
  proposeTrack: (body: { prompt?: string; messages?: Array<{ role: 'user' | 'assistant'; content: string }> }) =>
    apiPost<LearnProposeResponse>('/learn/tracks/propose', body),
  confirmTrack: (body: { originalPrompt: string; conversationSummary?: string; plan: LearnPlanDraft }) =>
    apiPost<{ track: LearnTrack }>('/learn/tracks/confirm', body),
  deleteTrack: (id: string) => apiDelete<{ ok: boolean }>(`/learn/tracks/${id}`),
  batchDeleteTracks: (ids: string[]) =>
    apiPost<{ ok: boolean; deleted: number }>('/learn/tracks/batch-delete', { ids }),
  reorderTracks: (order: string[]) =>
    apiPatch<{ ok: boolean; count: number }>('/learn/tracks/reorder', { order }),
  generateBranches: (id: string, prompt?: string) => apiPost<{ parentId: string; items: LearnNode[] }>(`/learn/nodes/${id}/branches`, { prompt }),
  completeNode: (id: string) => apiPost<{ progress: number }>(`/learn/nodes/${id}/complete`),
  heatmap: (params: { days?: number; from?: string; to?: string } = {}) => {
    const tzOffsetMin = new Date().getTimezoneOffset()
    const qs: string[] = [`tzOffsetMin=${tzOffsetMin}`]
    if (params.from && params.to) {
      qs.push(`from=${params.from}`, `to=${params.to}`)
    } else {
      qs.push(`days=${params.days ?? 35}`)
    }
    return apiGet<{ todayKey: string; streak: number; items: Array<{ date: string; count: number }> }>(
      `/learn/heatmap?${qs.join('&')}`
    )
  },
  // ── Quiz ── (M4 起：仅 short 简答题 + code 代码题；选择题已废弃)
  getNodeQuiz: (nodeId: string) =>
    apiGet<{ quizId: string; passScore: number; generatedAt: string; questions: Array<QuizClientQuestion> }>(`/learn/nodes/${nodeId}/quiz`),
  generateNodeQuiz: (nodeId: string) =>
    apiPost<{ quizId: string; passScore: number; generatedAt: string; questions: Array<QuizClientQuestion> }>(`/learn/nodes/${nodeId}/quiz/generate`, {}),
  submitQuizAttempt: (nodeId: string, body: {
    answers: Array<{
      questionId: string
      text?: string
      code?: string
      testResults?: Array<{ index: number; passed: boolean; actualOutput?: string; error?: string; hidden?: boolean }>
    }>
    durationMs?: number
  }) =>
    apiPost<{ score: number; passed: boolean; passScore: number; breakdown: Array<QuizBreakdownItem> }>(`/learn/nodes/${nodeId}/quiz/attempt`, body),

  // ── Widget（互动 HTML / 流程图 / 代码窗口） ──
  generateNodeWidget: (nodeId: string, body: { widgetType: 'simulation' | 'diagram' | 'code' | 'mindmap'; widgetOutline: Record<string, unknown>; nodeContext?: string }) =>
    apiPost<{ widgetType: string; html: string; widgetConfig: any; teacherActions: any }>(`/learn/nodes/${nodeId}/widget`, body),

  // ── 节点学习内容相关的推荐（社区帖子 + 视频，按关键词匹配 + 视频语义分） ──
  getNodeRecommendations: (nodeId: string, body?: { force?: boolean }) =>
    apiPost<{
      cached: boolean
      keywords: string[]
      posts: Array<{
        kind: 'post'; id: string; title: string; excerpt: string; cover?: string | null; category?: string | null
        tags: string[]; likesCount: number; viewsCount: number; publishedAt?: string | null
        author: { id: string; username: string; nickname: string; avatar?: string | null }
        matchScore: number
      }>
      videos: Array<{
        kind: 'video'; id: string; title: string; description?: string | null; cover: string
        duration: number; tags: string[]; viewsCount: number; likesCount: number; publishedAt?: string | null
        semanticSummary?: string | null; semanticTopics?: string[]
        author: { id: string; username: string; nickname: string; avatar?: string | null }
        matchScore: number
      }>
    }>(`/learn/nodes/${nodeId}/recommendations`, body || {}),

  extractAttachmentText: async (file: File): Promise<{ filename: string; mimeType: string; text: string; originalLength: number; truncated: boolean }> => {
    const form = new FormData()
    form.append('file', file)
    const token = localStorage.getItem('kapibala.accessToken') || ''
    const res = await fetch(`${(import.meta.env.VITE_API_BASE || '/api')}/learn/attachments/extract`, {
      method: 'POST',
      body: form,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include'
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data?.error || `附件解析失败 (${res.status})`)
    }
    return res.json()
  },
  proposeStreamUrl: () => `${(import.meta.env.VITE_API_BASE || '/api')}/learn/tracks/propose/stream`,
  nodeContentUrl: (id: string) => `${(import.meta.env.VITE_API_BASE || '/api')}/learn/nodes/${id}/content`
}

// -------- Wallet / Payment / Subscriptions --------
/** 中文：钱包/支付/订阅接口。包括余额、流水、打赏、实名、银行卡、充提、API Key、用量统计等。 */
export const WalletApi = {
  balance: () => apiGet<WalletBalance>('/wallet/balance'),
  history: (q: { page?: number; pageSize?: number; kind?: string } = {}) => apiGet<{ total: number; page: number; pageSize: number; items: Transaction[] }>('/wallet/transactions', q),
  rewards: (q: { role?: 'sent' | 'received'; page?: number; pageSize?: number } = {}) => apiGet<{ total: number; page: number; pageSize: number; items: RewardRecord[] }>('/wallet/rewards', q),
  reward: (body: { targetType: RewardTargetType; targetId: string; points?: number; amount?: number; message?: string }) =>
    apiPost<{ ok: boolean; rewardId: string; wallet: { points: number; cash: number; frozen: number }; refUrl?: string }>('/wallet/reward', body),
  verification: () => apiGet<{ item: UserVerificationProfile | null }>('/wallet/verification'),
  submitVerification: (body: { realName: string; idNumber: string; idType?: string }) =>
    apiPost<{ item: UserVerificationProfile }>('/wallet/verification', body),
  bankAccounts: () => apiGet<{ items: BankAccountProfile[] }>('/wallet/bank-accounts'),
  addBankAccount: (body: { bankName: string; bankCode?: string; cardNumber: string; cardHolderName: string; phoneReserved: string; isDefault?: boolean }) =>
    apiPost<{ item: BankAccountProfile }>('/wallet/bank-accounts', body),
  setDefaultBankAccount: (id: string) => apiPost<{ item: BankAccountProfile }>(`/wallet/bank-accounts/${id}/default`),
  disableBankAccount: (id: string) => apiPost<{ item: BankAccountProfile }>(`/wallet/bank-accounts/${id}/disable`),
  topup: (amount: number, channel: 'alipay' | 'wechat' | 'stripe') => apiPost<{ payUrl: string; orderId: string }>('/wallet/topup', { amount, channel }),
  withdrawals: (q: { page?: number; pageSize?: number } = {}) => apiGet<{ total: number; page: number; pageSize: number; items: WithdrawalRequestItem[] }>('/wallet/withdrawals', q),
  withdraw: (amount: number, bankAccountId: string) => apiPost<{ orderId: string; withdrawalId: string; item: WithdrawalRequestItem }>('/wallet/withdraw', { amount, bankAccountId }),
  apiKeys: () => apiGet<WalletApiKey[]>('/wallet/apikeys'),
  apiCenter: (days = 7) => apiGet<ApiCenterOverview>('/wallet/api-center', { days }),
  quotaConfig: () => apiGet<ApiQuotaConfig>('/wallet/api-config/quota'),
  saveQuotaConfig: (body: Partial<ApiQuotaConfig>) => apiPut<ApiQuotaConfig>('/wallet/api-config/quota', body),
  routeConfigs: () => apiGet<ApiRouteConfig[]>('/wallet/api-config/routes'),
  saveRouteConfigs: (body: { items: ApiRouteConfig[] }) => apiPut<{ items: ApiRouteConfig[] }>('/wallet/api-config/routes', body),
  createApiKey: (body: { name: string; provider?: string; quotaTokens?: number; groupName?: string; rateLimitPerMin?: number; expiresAt?: string | null; unlimitedQuota?: boolean; batchCount?: number }) =>
    apiPost<{ id: string; name: string; prefix: string; key: string; createdAt: string; items?: WalletApiKey[] }>('/wallet/apikeys', body),
  updateApiKey: (id: string, body: { name?: string; enabled?: boolean; rateLimitPerMin?: number; balanceUsd?: number; groupName?: string; quotaTokens?: number; unlimitedQuota?: boolean }) =>
    apiPatch<{ id: string; name: string; enabled: boolean }>(`/wallet/apikeys/${id}`, body),
  deleteApiKey: (id: string) => apiDelete<{ ok: boolean }>(`/wallet/apikeys/${id}`),
  aiUsage: (days = 30) => apiGet<AiUsageOverview>('/wallet/ai-usage', { days })
}

// -------- Search --------
/** 中文：全站搜索接口与搜索建议。 */
export const SearchApi = {
  global: (q: string, scope?: string) => apiGet<SearchResponse>('/search', { q, scope }),
  suggestions: (q: string) => apiGet<{ suggestions: string[] }>('/search/suggestions', { q })
}

// -------- Services --------
/** 中文：付费服务接口。包含服务列表/详情/下单/订单列表与详情。 */
export const ServiceApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<Service>>('/services', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<Service>(`/services/${id}`, params),
  create: (body: { title: string; description: string; category?: string; price: number; cover?: string; tags?: string[]; responseTime?: string }) => apiPost<{ id: string; status: string }>('/services', body),
  order: (id: string, body: { requirement?: string } = {}) => apiPost<{ orderId: string; status: string }>(`/services/${id}/order`, body),
  orderList: (q: { role?: 'buyer' | 'seller' | 'all'; status?: string; take?: number } = {}) => apiGet<ServiceOrderListResponse>('/services/orders', q),
  orderDetail: (orderId: string) => apiGet<{ order: ServiceOrderDetail }>(`/services/orders/${orderId}`)
}

// -------- Columns --------
/** 中文：专栏接口。包含专栏 CRUD、订阅、我的专栏、内容列表。 */
export const ColumnApi = {
  list: (q: Record<string, unknown> = {}) => apiGet<PaginatedResult<any>>('/columns', q),
  detail: (id: string, params?: Record<string, unknown>) => apiGet<any>(`/columns/${id}`, params),
  create: (body: { title: string; description?: string; cover?: string | null; pricing?: string; price?: number; frequency?: string; tags?: string[] }) => apiPost<{ id: string; status: string; message: string }>('/columns', body),
  update: (id: string, body: Record<string, unknown>) => apiPatch<{ id: string; status: string }>(`/columns/${id}`, body),
  remove: (id: string) => apiDelete<{ ok: boolean }>(`/columns/${id}`),
  subscribe: (id: string) => apiPost<{ subscribed: boolean }>(`/columns/${id}/subscribe`),
  mine: () => apiGet<{ items: Array<{ id: string; title: string; postsCount: number; subscribersCount: number }> }>('/columns/mine'),
  contents: (id: string) => apiGet<{ items: Array<{ id: string; title: string; cover?: string; createdAt?: string; kind: 'post' | 'video' }> }>(`/columns/${id}/contents`),
}

// -------- Notifications / Inbox --------
/** 中文：通知接口（列表/标记单条已读/全部已读）。 */
export const NotificationApi = {
  list: () => apiGet<NotificationItem[]>('/notifications'),
  markRead: (id: string) => apiPost<{ ok: boolean; summary: InboxSummary }>(`/notifications/${id}/read`),
  markAllRead: () => apiPost<{ ok: boolean; summary: InboxSummary }>('/notifications/read-all')
}

/** 中文：收件箱接口。整合通知与私信会话、消息收发与已读标记。 */
export const InboxApi = {
  bootstrap: (take = 40) => apiGet<InboxBootstrap>('/inbox/bootstrap', { take }),
  summary: () => apiGet<InboxSummary>('/inbox/summary'),
  notifications: (take = 60) => apiGet<NotificationItem[]>('/inbox/notifications', { take }),
  dmThreads: (take = 40) => apiGet<DmThread[]>('/inbox/dm/threads', { take }),
  dmMessages: (peerId: string, take = 50) => apiGet<DmMessage[]>(`/inbox/dm/threads/${peerId}/messages`, { take }),
  sendDm: (peerId: string, content: string) => apiPost<{ message: DmMessage; thread: DmThread; summary: InboxSummary }>(`/inbox/dm/threads/${peerId}/messages`, { content }),
  markDmThreadRead: (peerId: string) => apiPost<{ ok: boolean; summary: InboxSummary }>(`/inbox/dm/threads/${peerId}/read`)
}

/** 中文：消息中心接口。聚合通知/公告/回复/订单/私信多个 Tab 的拉取与已读、订单交付确认。 */
export const MessageCenterApi = {
  bootstrap: (take = 20) => apiGet<MessageCenterBootstrap>('/message-center/bootstrap', { take }),
  markAllRead: (tab: 'notification' | 'announcement' | 'reply' | 'order' | 'dm') => apiPost<{ ok: boolean; summary: MessageCenterSummary }>('/message-center/read-all', { tab: tab === 'announcement' ? 'notification' : tab }),
  markOrderRead: (orderId: string) => apiPost<{ ok: boolean; summary: MessageCenterSummary }>(`/message-center/orders/${orderId}/read`),
  deliverOrder: (orderId: string, deliverable: string) => apiPost<{ ok: boolean; summary: MessageCenterSummary; order: { id: string; status: string; statusLabel: string; deliverable?: string; updatedAt: string } }>(`/message-center/orders/${orderId}/deliver`, { deliverable }),
  confirmOrder: (orderId: string, body: { rating?: number; review?: string } = {}) => apiPost<{ ok: boolean; summary: MessageCenterSummary }>(`/message-center/orders/${orderId}/confirm`, body)
}

/** 中文：内容举报接口（提交举报、我的举报记录）。 */
export const ReportApi = {
  submit: (body: { targetType: 'post' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp' | 'video' | 'service' | 'idea'; targetId: string; reason: string; detail?: string }) =>
    apiPost<{ ok: boolean; id: string; status: string; duplicated?: boolean }>('/reports', body),
  mine: (q: { page?: number; pageSize?: number } = {}) =>
    apiGet<{ total: number; page: number; pageSize: number; hasMore: boolean; items: Array<{ id: string; targetType: string; targetId: string; reason: string; detail?: string; status: string; resolutionNote?: string; handledAt?: string; createdAt: string }> }>('/reports/mine', q)
}

// -------- AI proxy --------
const getApiBase = () => {
  const base = import.meta.env.VITE_API_BASE || '/api'
  return base.endsWith('/api') ? base : `${base}/api`
}

/** 中文：AI 代理接口。封装聊天、模型列表、路由推荐、流式 URL 拼接。 */
export const AiApi = {
  // 中文：同步聊天补全
  chat: (messages: AiMessage[], model = 'deepseek-v3', scene: AiScene = 'chat') =>
    apiPost<AiChatResponse>('/ai/chat', { messages, model, scene }),
  // 中文：可用模型列表
  models: () => apiGet<{ items: AiAvailableModel[] }>('/ai/models'),
  // 中文：根据 Prompt 推荐模型路由
  recommendRoute: (prompt: string, scene: AiScene = 'chat') =>
    apiGet<{ route: AiRouteResolution }>('/ai/route/recommend', { prompt, scene }),
  // 中文：流式聊天 SSE 接口 URL
  streamUrl: () => `${getApiBase()}/ai/chat/stream`
}

// -------- User Feedback（社区共建） --------
/** 中文：用户反馈接口（提交反馈、查看自己提过的反馈）。 */
export const FeedbackApi = {
  submit: (body: { category: 'feature' | 'bug' | 'ux' | 'other'; content: string }) =>
    apiPost<{ ok: boolean; id: string }>('/feedback', body),
  mine: (q: { page?: number; pageSize?: number } = {}) =>
    apiGet<{ total: number; page: number; pageSize: number; hasMore: boolean; items: Array<{ id: string; category: string; content: string; status: string; adminNote?: string; createdAt: string }> }>('/feedback/mine', q),
}

// -------- 收藏夹 + 统一收藏 --------
export interface BookmarkFolderItem {
  id: string
  name: string
  description: string
  icon: string
  isDefault: boolean
  itemCount: number
  createdAt: string
  updatedAt: string
}
export interface BookmarkItem {
  id: string
  targetType: string
  targetId: string
  targetTitle: string | null
  targetCover: string | null
  folderId: string | null
  folderName: string | null
  folderIcon: string | null
  createdAt: string
}
/** 中文：统一收藏接口。包含收藏夹的 CRUD 与跨内容类型的收藏增删改查。 */
export const BookmarkApi = {
  // 收藏夹 CRUD
  folders: () => apiGet<BookmarkFolderItem[]>('/bookmark-folders'),
  createFolder: (body: { name: string; description?: string; icon?: string }) =>
    apiPost<BookmarkFolderItem>('/bookmark-folders', body),
  updateFolder: (id: string, body: { name?: string; description?: string; icon?: string }) =>
    apiPut<BookmarkFolderItem>(`/bookmark-folders/${id}`, body),
  deleteFolder: (id: string) => apiDelete<{ ok: boolean }>(`/bookmark-folders/${id}`),

  // 统一收藏
  add: (body: { targetType: string; targetId: string; folderId?: string | null; targetTitle?: string; targetCover?: string }) =>
    apiPost<{ bookmarked: boolean; folderId: string | null; bookmarkId?: string; updated?: boolean }>('/bookmarks', body),
  remove: (targetType: string, targetId: string) =>
    apiDelete<{ bookmarked: boolean }>(`/bookmarks?targetType=${targetType}&targetId=${targetId}`),
  check: (targetType: string, targetId: string) =>
    apiGet<{ bookmarked: boolean; folderId: string | null }>(`/bookmarks/check?targetType=${targetType}&targetId=${targetId}`),
  list: (q: { targetType?: string; folderId?: string; page?: number; pageSize?: number } = {}) =>
    apiGet<{ total: number; page: number; pageSize: number; items: BookmarkItem[] }>('/bookmarks', q),
  move: (bookmarkId: string, folderId: string | null) =>
    apiPut<{ ok: boolean; folderId: string | null }>(`/bookmarks/${bookmarkId}/move`, { folderId }),
}

// -------- 站点配置（公告/本周推荐工具/视频Banner） --------
/** 中文：站点配置接口（公告、本周推荐工具、视频 Banner 等键值对）。 */
export const SiteConfigApi = {
  // 中文：按 key 读取一项站点配置
  get: (key: string) => apiGet<{ key: string; value: any; updatedAt: string | null }>(`/site-config/${key}`),
}

// -------- Admin Panel --------
export interface AdminReportItem {
  id: string
  targetType: string
  targetId: string
  reason: string
  detail?: string
  status: string
  resolutionNote?: string
  handledAt?: string
  createdAt: string
  reporter?: { id: string; nickname: string; username?: string; avatar?: string | null }
  reviewer?: { id: string; nickname: string; username?: string; avatar?: string | null }
}

export interface AdminServiceItem {
  id: string
  title: string
  description: string
  category?: string
  price: number
  status: string
  reviewStatus?: string
  reviewNote?: string
  cover?: string | null
  tags?: string[]
  createdAt: string
  updatedAt: string
  author?: { id: string; nickname: string; username?: string; avatar?: string | null }
}

export interface AdminOrderItem {
  id: string
  status: string
  statusLabel: string
  amount: number
  requirement?: string
  deliverable?: string
  createdAt: string
  updatedAt: string
  service: { id: string; title: string }
  buyer: { id: string; name: string }
  seller: { id: string; name: string }
}

/** 中文：管理后台接口。包含举报审核、服务上架审核、订单管理等。 */
export const AdminApi = {
  // Reports
  reports: (q: { page?: number; pageSize?: number; status?: string; targetType?: string } = {}) =>
    apiGet<{ total: number; page: number; pageSize: number; hasMore: boolean; items: AdminReportItem[] }>('/admin/reports', q),
  reportDetail: (id: string) =>
    apiGet<AdminReportItem & { targetPreview?: any }>(`/admin/reports/${id}`),
  reportAction: (id: string, body: { status: 'in_review' | 'action_taken' | 'rejected'; resolutionNote?: string; action?: 'none' | 'unpublish' | 'soft_delete' | 'warn_author' }) =>
    apiPost<{ ok: boolean; report: AdminReportItem; appliedAction: string | null }>(`/admin/reports/${id}/action`, body),

  // Services review
  services: (q: { page?: number; pageSize?: number; reviewStatus?: string; status?: string } = {}) =>
    apiGet<{ total: number; page: number; pageSize: number; hasMore: boolean; items: AdminServiceItem[] }>('/admin/services', q),
  approveService: (id: string, note?: string) =>
    apiPost<{ ok: boolean }>(`/admin/services/${id}/approve`, { note }),
  rejectService: (id: string, note: string) =>
    apiPost<{ ok: boolean }>(`/admin/services/${id}/reject`, { note }),
}
