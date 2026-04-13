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
  avatar?: string
  bio?: string
  tags?: string[]
  level?: number
  points?: number
  followers?: number
  following?: number
  isFollowing?: boolean
  createdAt?: ISODate
  role?: 'user' | 'creator' | 'moderator' | 'admin'
}

export interface AuthLoginPayload {
  method: 'phone' | 'email' | 'password'
  phone?: string
  email?: string
  code?: string
  password?: string
}
export interface AuthRegisterPayload {
  phone?: string
  email?: string
  code: string
  password?: string
  nickname: string
}
export interface LoginResponse {
  accessToken: string
  refreshToken?: string
  user: UserProfile
}

export interface Post {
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
  createdAt: ISODate
  updatedAt?: ISODate
}

export interface PostListQuery {
  page?: number
  pageSize?: number
  sort?: 'latest' | 'hot' | 'featured'
  tab?: 'recommend' | 'following' | 'latest' | 'featured'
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

export interface Note {
  id: Id
  title: string
  contentMarkdown: string
  contentHtml?: string
  owner: Id
  folderId?: Id
  tags: string[]
  isPublic?: boolean
  pinned?: boolean
  updatedAt: ISODate
  createdAt: ISODate
}

export interface Model {
  id: Id
  name: string
  displayName: string
  author: UserProfile | { name: string; avatar?: string }
  description: string
  tags: string[]
  license: string
  parameters?: string
  context?: string
  downloads: number
  likes: number
  modality?: string
  createdAt: ISODate
  files?: Array<{ name: string; size: number; url?: string }>
  repoUrl?: string
  benchmarks?: Array<{ name: string; score: number }>
}

export interface Dataset {
  id: Id
  name: string
  author: UserProfile | { name: string }
  description: string
  tags: string[]
  size: string
  rows?: number
  format?: string
  license: string
  downloads: number
  updatedAt: ISODate
}

export interface Tool {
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
  author?: UserProfile | { name: string }
}

export interface Video {
  id: Id
  title: string
  cover: string
  duration: number
  playUrl?: string
  author: UserProfile | { name: string; avatar?: string }
  views: number
  likes: number
  publishedAt: ISODate
  tags: string[]
  description?: string
}

export interface LearnTrack {
  id: Id
  title: string
  description?: string
  color?: string
  progress: number
  nodes: LearnNode[]
}
export interface LearnNode {
  id: Id
  trackId: Id
  title: string
  level: number
  parentId?: Id
  children?: LearnNode[]
  kind: 'concept' | 'lesson' | 'project' | 'quiz'
  done?: boolean
  contentUrl?: string
  description?: string
  resources?: Array<{ title: string; url: string; type: string }>
}

export interface SkillCard {
  id: Id
  name: string
  description: string
  category: string
  tags: string[]
  author?: UserProfile | { name: string }
  downloads: number
  likes: number
  prompt?: string
  examples?: string[]
}

export interface McpServer {
  id: Id
  name: string
  slug: string
  description: string
  url?: string
  capabilities: string[]
  author?: UserProfile | { name: string }
  tags: string[]
  status: 'online' | 'offline' | 'beta'
}

export interface WalletBalance {
  points: number
  cash: number
  frozen: number
  currency: 'CNY' | 'USD'
  level?: string
}
export interface Transaction {
  id: Id
  kind: 'topup' | 'withdraw' | 'buy' | 'sell' | 'reward' | 'refund'
  amount: number
  status: 'pending' | 'success' | 'failed' | 'cancelled'
  description?: string
  createdAt: ISODate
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
  type: 'system' | 'like' | 'comment' | 'follow' | 'mention' | 'order' | 'dm'
  title: string
  body?: string
  read: boolean
  avatar?: string
  refUrl?: string
  createdAt: ISODate
}
