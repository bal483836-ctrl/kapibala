export type Id = string
export type ISODate = string

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  hasMore: boolean
}

export interface UserProfile {
  id: Id
  username: string
  nickname: string
  email?: string
  phone?: string
  phoneVerified?: boolean
  emailVerified?: boolean
  avatar?: string
  bio?: string
  headline?: string
  website?: string
  github?: string
  location?: string
  avatarColor?: string
  coverImage?: string
  tags?: string[]
  level?: number
  points?: number
  followers?: number
  following?: number
  followersCount?: number
  postsCount?: number
  likesCount?: number
  isFollowing?: boolean
  createdAt?: ISODate
  role?: 'user' | 'creator' | 'moderator' | 'admin'
}

export interface ProfileFolderItem {
  id: Id
  name: string
  icon?: string
  itemCount?: number
  updatedAt?: ISODate
  description?: string
}

export interface ProfileBookmarkItem {
  id: Id
  postId?: Id
  title: string
  author?: string
  createdAt: ISODate
  refUrl: string
  cover?: string
  folderId?: Id | null
  folderName?: string
  type?: string
}

export interface ProfileHistoryItem {
  id: Id
  type: string
  title: string
  subtitle?: string
  createdAt: ISODate
  refUrl: string
  cover?: string
  authorName?: string
  authorAvatar?: string
  authorColor?: string
  metaLabel?: string
}

export interface ProfileSubscriptionItem {
  id: Id
  title: string
  authorName?: string
  amount?: number
  priceLabel?: string
  createdAt?: ISODate
  refUrl?: string
}

export interface ProfileCenterStats {
  posts: number
  notes: number
  likes: number
  views: number
  followers?: number
  following?: number
  favorites?: number
  subscribers?: number
}

export interface ProfileCenterOverview {
  profile: UserProfile
  stats: ProfileCenterStats
  folders: ProfileFolderItem[]
  bookmarks: ProfileBookmarkItem[]
  history: ProfileHistoryItem[]
  subscriptions: ProfileSubscriptionItem[]
}

export interface AuthLoginPayload {
  method: 'phone' | 'email' | 'password'
  phone?: string
  email?: string
  username?: string
  code?: string
  password?: string
}
export interface AuthRegisterPayload {
  phone?: string
  email?: string
  code: string
  username: string
  password: string
  confirmPassword: string
  nickname?: string
  termsAgreed: true
}

export interface SiteStats {
  activeUsers: number
  learningItems: number
  aiResources: number
  breakdown?: {
    posts?: number; videos?: number; models?: number;
    ideas?: number; skills?: number; mcps?: number;
  }
  updatedAt: string
}
export interface LoginResponse {
  accessToken: string
  refreshToken?: string
  user: UserProfile
}

export interface RewardStats {
  rewardsCount?: number
  rewardPoints?: number
  rewardAmount?: number
}

export interface Post extends RewardStats {
  id: Id
  title: string
  excerpt: string
  cover?: string
  contentMarkdown?: string
  author: UserProfile
  tags: string[]
  category?: string
  type: 'article' | 'video' | 'question' | 'announcement'
  likes: number
  comments: number
  views: number
  collects: number
  isLiked?: boolean
  isBookmarked?: boolean
  isPaid?: boolean
  commentsCount?: number
  createdAt: ISODate
  updatedAt?: ISODate
}

export interface PostListQuery {
  page?: number
  pageSize?: number
  sort?: 'latest' | 'hot' | 'featured'
  tab?: 'recommend' | 'following' | 'latest' | 'featured' | 'hot' | 'video'
  tag?: string
  author?: string
}

export interface Comment {
  id: Id
  postId: Id
  author: UserProfile
  content: string
  parentId?: Id
  replies?: Comment[]
  likes: number
  isLiked?: boolean
  createdAt: ISODate
}

export interface NoteFolder {
  id: Id
  ownerId?: Id
  name: string
  parentId?: Id | null
  orderIndex?: number
  createdAt?: ISODate
  updatedAt?: ISODate
}

export interface NoteAttachment {
  id: Id
  noteId?: Id
  uploadId: Id
  ownerId?: Id
  kind: 'file' | 'image' | 'cover' | 'reference'
  orderIndex?: number
  createdAt?: ISODate
  upload?: {
    id: Id
    url: string
    key?: string
    mimeType?: string
    size?: number
    etag?: string | null
  }
}

export interface NotePublishLink {
  id: Id
  noteId?: Id
  postId: Id
  ownerId?: Id
  channel: string
  status: string
  createdAt?: ISODate
  updatedAt?: ISODate
  post?: {
    id: Id
    title?: string
    type?: string
  }
}

export interface Note {
  id: Id
  title: string
  contentMarkdown: string
  contentHtml?: string
  owner: Id
  folderId?: Id | null
  folder?: NoteFolder | null
  tags: string[]
  isPublic?: boolean
  pinned?: boolean
  orderIndex?: number
  attachments?: NoteAttachment[]
  publishLinks?: NotePublishLink[]
  updatedAt: ISODate
  createdAt: ISODate
}

export interface Model extends RewardStats {
  id: Id
  name: string
  displayName: string
  author: UserProfile | { name?: string; nickname?: string; avatar?: string | null }
  description: string
  tags: string[]
  license: string
  parameters?: string
  context?: string
  downloads: number
  likes: number
  modality?: string
  createdAt: ISODate
  updatedAt?: ISODate
  files?: Array<{ name: string; size: number | string; url?: string }>
  repoUrl?: string
  benchmarks?: Array<{ name: string; score: number | string; note?: string }>
  providers?: string[]
  tree?: string[]
  architecture?: string
  tensorType?: string
  trainCutoff?: ISODate | string
  paper?: string
}

export interface Dataset extends RewardStats {
  id: Id
  name: string
  author: UserProfile | { name?: string; nickname?: string; avatar?: string | null }
  description: string
  tags: string[]
  size: string
  rows?: number
  format?: string
  license: string
  downloads: number
  likes?: number
  url?: string
  fields?: string[]
  previewRows?: Array<Record<string, string>>
  files?: Array<{ name: string; size: number | string; url?: string }>
  createdAt?: ISODate
  updatedAt: ISODate
}

export interface NoteSearchResult {
  id: Id
  projectionId: Id
  title: string
  excerpt?: string | null
  tags: string[]
  visibility: 'public' | 'private' | 'unlisted'
  updatedAt: ISODate
  payload?: {
    folder?: { id: Id; name: string } | null
    pinned?: boolean
    publish?: {
      id: Id
      postId: Id
      channel: string
      status: string
      updatedAt: ISODate
    } | null
    wordCount?: number
    attachmentCount?: number
  } | null
}

export interface ToolReviewItem {
  id: Id
  userId: Id
  author: string
  avatar?: string | null
  rating: number
  content: string
  createdAt: ISODate
  editable?: boolean
}

export interface ToolReviewSummary {
  average: number
  total: number
  breakdown: Array<{ stars: number; count: number }>
}

export interface Tool extends RewardStats {
  id: Id
  name: string
  slug: string
  tagline?: string
  description: string
  cover?: string
  icon?: string
  category: string
  pricing: 'free' | 'freemium' | 'paid'
  url: string
  stars: number
  reviews?: number
  tags: string[]
  author?: UserProfile | { name?: string; nickname?: string; avatar?: string | null }
  reviewSummary?: ToolReviewSummary
  reviewsList?: ToolReviewItem[]
}

export interface VideoChapter { time: number; title: string }
export interface VideoSource { quality: string; url: string; bandwidth: number }
export interface Video extends RewardStats {
  id: Id
  title: string
  cover: string
  duration: number
  playUrl?: string
  hlsUrl?: string | null
  sources?: VideoSource[] | null
  chapters?: VideoChapter[] | null
  transcodingStatus?: 'none' | 'pending' | 'processing' | 'done' | 'failed'
  author: UserProfile | { name: string; avatar?: string }
  views: number
  likes: number
  bookmarksCount?: number
  commentsCount?: number
  publishedAt: ISODate
  tags: string[]
  description?: string
  liked?: boolean
  bookmarked?: boolean
  columnId?: string | null
  column?: { id: string; title: string; cover?: string | null; pricing?: string; price?: string | number } | null
}

export interface LearnTrack {
  id: Id
  title: string
  description?: string
  color?: string
  progress: number
  originalPrompt?: string | null
  nodes: LearnNode[]
}

export interface LearnPlanNodeDraft {
  title: string
  description?: string
  kind?: string
  level?: number
}

export interface LearnPlanDraft {
  title: string
  description?: string
  nodes: LearnPlanNodeDraft[]
}

export interface LearnProposeResponse {
  originalPrompt: string
  reply: string
  plan: LearnPlanDraft
}
export interface LearnNode {
  id: Id
  trackId: Id
  title: string
  level: number
  parentId?: Id
  children?: LearnNode[]
  kind: 'concept' | 'lesson' | 'project'
  done?: boolean
  contentUrl?: string
  description?: string
  resources?: Array<{ title: string; url: string; type: string }>
}

export interface SkillCard extends RewardStats {
  id: Id
  name: string
  description: string
  category: string
  tags: string[]
  author?: UserProfile | { name?: string; nickname?: string; avatar?: string | null }
  downloads: number
  likes: number
  prompt?: string
  examples?: string[]
  relatedImports?: string[]
  files?: Array<{ name: string; size: number | string; url?: string }>
  createdAt?: ISODate
  updatedAt?: ISODate
}

export interface McpServer extends RewardStats {
  id: Id
  name: string
  slug: string
  description: string
  url?: string
  capabilities: string[]
  author?: UserProfile | { name?: string; nickname?: string; avatar?: string | null }
  tags: string[]
  status: 'online' | 'offline' | 'beta'
  installCommand?: string
  related?: string[]
  createdAt?: ISODate
  updatedAt?: ISODate
}

export type AiRole = 'user' | 'assistant' | 'system'
export type AiProviderId = 'deepseek' | 'openai' | 'anthropic' | 'mock'
export type AiScene = 'chat' | 'ghost' | 'inline' | 'router'
export type AiTaskComplexity = 'simple' | 'complex'

export interface AiMessage {
  role: AiRole
  content: string
}

export interface AiRouteResolution {
  providerId: AiProviderId
  model: string
  label: string
  scene: AiScene
  complexity: AiTaskComplexity
  source: 'hint' | 'scene-default' | 'fallback'
  reason: string
}

export interface AiAvailableModel {
  id: string
  label: string
  provider: AiProviderId
  enabled: boolean
  kind: 'chat' | 'reasoning' | 'small' | 'fallback'
  recommendedFor: AiScene[]
  description: string
}

export interface AiChatResponse {
  text: string
  route: AiRouteResolution
}

export interface AiGhostResponse {
  text: string
  route: AiRouteResolution
}

export interface WalletBalance {
  points: number
  cash: number
  frozen: number
  currency: 'CNY' | 'USD'
  level?: string | number
  userPoints?: number
}

export interface UserVerificationProfile {
  id: Id
  realName: string
  idType: string
  idNumberMasked: string
  status: 'unverified' | 'pending' | 'verified' | 'rejected' | 'risk_review'
  reviewStatus: 'pending' | 'approved' | 'rejected'
  riskDecision: 'pass' | 'review' | 'block'
  submittedAt?: ISODate | null
  reviewedAt?: ISODate | null
  rejectReason?: string | null
  riskReason?: string | null
  createdAt?: ISODate
  updatedAt?: ISODate
}

export interface BankAccountProfile {
  id: Id
  bankName: string
  bankCode?: string | null
  cardHolderName: string
  cardMasked: string
  cardLast4: string
  phoneReserved?: string | null
  status: 'pending' | 'active' | 'rejected' | 'disabled' | 'risk_hold'
  riskDecision: 'pass' | 'review' | 'block'
  isDefault: boolean
  verified: boolean
  submittedAt?: ISODate | null
  reviewedAt?: ISODate | null
  rejectReason?: string | null
  riskReason?: string | null
  createdAt?: ISODate
  updatedAt?: ISODate
}

export interface WithdrawalRequestItem {
  id: Id
  amount: number
  status: 'pending' | 'under_review' | 'approved' | 'processing' | 'success' | 'rejected' | 'failed' | 'cancelled' | 'risk_blocked'
  riskDecision: 'pass' | 'review' | 'block'
  requestedAt?: ISODate | null
  reviewedAt?: ISODate | null
  processedAt?: ISODate | null
  rejectReason?: string | null
  riskReason?: string | null
  failureReason?: string | null
  bankAccount?: BankAccountProfile
  transactionId?: Id | null
  createdAt?: ISODate
  updatedAt?: ISODate
}

export type RewardTargetType = 'post' | 'video' | 'model' | 'dataset' | 'skill' | 'mcp' | 'service' | 'idea'

export interface Transaction {
  id: Id
  kind: 'topup' | 'withdraw' | 'buy' | 'sell' | 'reward' | 'refund' | 'sub'
  amount: number
  pointsDelta?: number
  channel?: string
  status: 'pending' | 'success' | 'failed' | 'cancelled'
  description?: string
  metadata?: Record<string, unknown> | null
  createdAt: ISODate
}

export interface RewardRecord {
  id: Id
  targetType: RewardTargetType
  targetId: Id
  amount: number
  points: number
  message?: string
  refUrl?: string
  sender?: Pick<UserProfile, 'id' | 'nickname' | 'avatar'>
  receiver?: Pick<UserProfile, 'id' | 'nickname' | 'avatar'>
  createdAt: ISODate
}

export interface WalletApiKey {
  id: Id
  name: string
  prefix: string
  provider: string
  quotaTokens: number
  usedTokens: number
  remainingTokens?: number | null
  enabled: boolean
  expiresAt?: ISODate | null
  createdAt: ISODate
  groupName?: string | null
  unlimitedQuota?: boolean
  rateLimitPerMin?: number | null
  balanceUsd?: number | null
  status?: 'active' | 'throttled' | 'disabled' | 'expired'
  lastErrorMessage?: string | null
  lastUsedAt?: ISODate | null
  revealHint?: string | null
}

export interface AiUsageSeriesPoint {
  date: string
  tokens: number
  requests: number
  costCny: number
}

export interface AiUsageOverview {
  totalTokens: number
  totalRequests: number
  totalCostCny: number
  avgLatencyMs: number
  daily: AiUsageSeriesPoint[]
  providerStats: Array<{ provider: string; tokens: number; requests: number; costCny: number }>
  sceneStats: Array<{ scene: string; count: number }>
  statusStats: Array<{ status: string; count: number }>
  apiKeys: WalletApiKey[]
}

export interface ApiQuotaConfig {
  enabled: boolean
  dailyLimitTokens: number
  monthlyLimitTokens: number
  dailyUsedTokens: number
  monthlyUsedTokens: number
  alertThresholds: number[]
  notifyInApp: boolean
  notifyEmail: boolean
  notifyWebhook: boolean
  webhookUrl?: string | null
  updatedAt?: ISODate
}

export interface ApiRouteConfig {
  id: Id
  sceneKey: string
  title: string
  description: string
  icon: string
  primaryModel: string
  backupModel: string
  priority: '高' | '均衡' | '低成本'
  retryCount: number
  enabled: boolean
  requestsToday: number
  successRate: number
  avgLatencyMs: number
  costPerRequestCny?: number
}

export interface ApiProviderFilterGroup {
  label: string
  items: Array<{
    id: string
    label: string
    count: number
    active?: boolean
  }>
}

export interface ApiMarketModel {
  id: Id
  provider: string
  vendor?: string
  modelType?: string
  name: string
  description: string
  inputPriceCny?: number
  outputPriceCny?: number
  platformFeeRate?: number
  inputPriceText: string
  outputPriceText: string
  rating: number
  ratingCount: number
  contextWindow: string
  latencyText: string
  successRateText: string
  maxOutputText: string
  capabilityTags: string[]
  useCases?: string[]
  modalities?: string[]
  publishedAt?: string | null
  trainingCutoff?: string | null
  rpmLimitText?: string | null
  tpmLimitText?: string | null
  concurrencyText?: string | null
  featureSupportText?: string | null
  status?: 'connected' | 'available' | 'preview'
  communityReview?: {
    author: string
    content: string
    ageLabel: string
  } | null
}

export interface ApiCenterOverview {
  usage: AiUsageOverview
  quota: ApiQuotaConfig
  routes: ApiRouteConfig[]
  market: {
    total: number
    providerGroups: ApiProviderFilterGroup[]
    modelTypeGroups?: ApiProviderFilterGroup[]
    capabilityGroups: ApiProviderFilterGroup[]
    billingGroups: ApiProviderFilterGroup[]
    endpoint: string
    platformFeeRate?: number
    platformFeeNote?: string
    items: ApiMarketModel[]
  }
}

export interface PublishPayload {
  type: 'article' | 'video' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp'
  title: string
  contentMarkdown?: string
  cover?: string
  tags?: string[]
  payload?: Record<string, unknown>
}

export interface NotificationItem {
  id: Id
  type: 'system' | 'like' | 'comment' | 'follow' | 'mention' | 'order' | 'dm' | 'reward' | 'publish' | 'review' | 'sale'
  title: string
  body?: string
  read: boolean
  avatar?: string
  refUrl?: string
  createdAt: ISODate
}

export interface InboxSummary {
  notificationsUnread: number
  dmUnread: number
  totalUnread: number
}

export interface MessageCenterSummary {
  notificationUnread: number
  replyUnread: number
  dmUnread: number
  orderUnread: number
  totalUnread: number
}

export interface DmThread {
  id: Id
  peerId: Id
  title: string
  subtitle?: string
  avatar?: string | null
  lastMessageId: Id
  lastMessage: string
  lastMessageAt: ISODate
  lastMessageDirection: 'in' | 'out'
  lastMessageRead: boolean
  unreadCount: number
}

export interface DmMessage {
  id: Id
  authorId: Id
  recipientId: Id
  peerId: Id
  content: string
  read: boolean
  createdAt: ISODate
  direction: 'in' | 'out'
}

export interface InboxBootstrap {
  summary: InboxSummary
  notifications: NotificationItem[]
  dmThreads: DmThread[]
}

export type MessageCenterTab = 'notification' | 'announcement' | 'dm' | 'order' | 'reply'

export interface MessageCenterItem {
  id: Id
  tab: MessageCenterTab
  unread: boolean
  badgeLabel: string
  actorName: string
  actorAvatar?: string | null
  actorLabel: string
  actorSubtitle?: string
  avatarColor?: string
  sourceTitle?: string
  title: string
  summary: string
  detailTitle: string
  detailBody: string
  detailMarkdown?: string
  official?: boolean
  refUrl?: string
  createdAt: ISODate
  quickActions?: string[]
  meta?: Record<string, any>
  peerId?: Id
  unreadCount?: number
  lastMessageId?: Id
  lastMessageAt?: ISODate
  lastMessageDirection?: 'in' | 'out'
  lastMessageRead?: boolean
  subtitle?: string
  avatar?: string | null
  orderId?: Id
  status?: string
  statusLabel?: string
  amount?: number
  requirement?: string
  deliverable?: string
  serviceTitle?: string
  sellerId?: Id
  buyerId?: Id
}

export interface MessageCenterBootstrap {
  summary: MessageCenterSummary
  notifications: MessageCenterItem[]
  replies: MessageCenterItem[]
  orders: MessageCenterItem[]
  dmThreads: MessageCenterItem[]
}

export interface ServiceOrderDetail {
  id: Id
  status: string
  statusLabel: string
  amount: number
  requirement?: string | null
  deliverable?: string | null
  createdAt: ISODate
  updatedAt: ISODate
  completedAt?: ISODate | null
  buyerId: Id
  sellerId: Id
  service: {
    id: Id
    title: string
    cover?: string | null
    category: string
    price: number
    status: string
  }
  buyer: {
    id: Id
    name: string
    avatar?: string | null
  }
  seller: {
    id: Id
    name: string
    avatar?: string | null
  }
  counterpart: {
    id: Id
    name: string
    avatar?: string | null
  }
  canDeliver: boolean
  canConfirm: boolean
}

export interface ServiceOrderListResponse {
  items: ServiceOrderDetail[]
}

export interface Service extends RewardStats {
  id: Id
  title: string
  description: string
  category: string
  price: number
  cover?: string
  tags: string[]
  rating: number
  reviewsCount: number
  ordersCount: number
  createdAt?: ISODate
  author?: UserProfile | { id?: Id; nickname?: string; avatar?: string }
}

export interface IdeaSearchResult {
  id: Id
  name: string
  slug: string
  tagline?: string
  description: string
  category: string
  tags: string[]
  status: string
  sdk: string
  cover?: string
  icon?: string
  likes: number
  views: number
  forks: number
  comments: number
  createdAt: ISODate
  author?: { id: string; nickname: string; avatar?: string }
}

export interface SearchResponse {
  notes: NoteSearchResult[]
  posts: Post[]
  users: UserProfile[]
  tools: Tool[]
  models: Model[]
  datasets: Dataset[]
  videos: Video[]
  skills: SkillCard[]
  mcp: McpServer[]
  services: Service[]
  ideas: IdeaSearchResult[]
}
