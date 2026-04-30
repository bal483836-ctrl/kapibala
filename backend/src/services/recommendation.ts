/**
 * Kapibala 社区内容推荐服务
 *
 * 包含：
 * 1. 基础热度得分计算（Base Score）
 * 2. 时间衰减排名（Hacker News 风格）
 * 3. Wilson Score 置信区间平滑
 * 4. 个性化标签加权
 * 5. 学习树路径推荐
 * 6. 定时分数重算 Worker
 */

import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'

/* ─── 权重配置 ─── */
export const SCORE_WEIGHTS = {
  view: 1,
  like: 5,
  comment: 10,
  bookmark: 15,
  fork: 15,
  reward: 20,
} as const

/* ─── 重力系数（衰减速度） ─── */
export const GRAVITY = {
  post: 1.5,
  video: 1.2,
  idea: 1.3,
  column: 1.0,
} as const

/* ─── 个性化标签加权倍数 ─── */
const TAG_BOOST_MULTIPLIER = 1.3

/* ─── Wilson Score 置信度 z 值（95%） ─── */
const WILSON_Z = 1.96

// ────────────────────────────────────────────────────────────────────────────────
// 核心算法函数
// ────────────────────────────────────────────────────────────────────────────────

/**
 * 计算内容的基础热度得分
 */
export function calcBaseScore(metrics: {
  views: number
  likes: number
  comments: number
  bookmarks?: number
  forks?: number
  rewards?: number
}): number {
  return (
    (metrics.views || 0) * SCORE_WEIGHTS.view +
    (metrics.likes || 0) * SCORE_WEIGHTS.like +
    (metrics.comments || 0) * SCORE_WEIGHTS.comment +
    (metrics.bookmarks || 0) * SCORE_WEIGHTS.bookmark +
    (metrics.forks || 0) * SCORE_WEIGHTS.fork +
    (metrics.rewards || 0) * SCORE_WEIGHTS.reward
  )
}

/**
 * Hacker News 风格时间衰减排名得分
 *
 * 公式: (baseScore + 1) / ((ageInHours + 2) ^ gravity)
 *
 * @param baseScore - 基础热度得分
 * @param createdAt - 内容发布时间
 * @param gravity - 重力系数，越大衰减越快
 */
export function calcRankingScore(
  baseScore: number,
  createdAt: Date,
  gravity: number
): number {
  const now = Date.now()
  const ageInHours = (now - createdAt.getTime()) / (1000 * 60 * 60)
  return (baseScore + 1) / Math.pow(ageInHours + 2, gravity)
}

/**
 * Wilson Score Interval 下界
 *
 * 用于在小样本情况下平滑"好评率"，避免少量交互的内容排名虚高。
 *
 * @param positive - 正面交互数（如点赞数）
 * @param total - 总交互数（如浏览数）
 * @returns Wilson 区间下界 [0, 1]
 */
export function wilsonScoreLowerBound(positive: number, total: number): number {
  if (total === 0) return 0
  const phat = positive / total
  const z = WILSON_Z
  const z2 = z * z

  const numerator =
    phat + z2 / (2 * total) - z * Math.sqrt((phat * (1 - phat) + z2 / (4 * total)) / total)
  const denominator = 1 + z2 / total

  return Math.max(0, numerator / denominator)
}

/**
 * 综合排名得分：结合时间衰减 + Wilson 置信度 + 个性化标签加权
 */
export function calcFinalScore(
  metrics: {
    views: number
    likes: number
    comments: number
    bookmarks?: number
    forks?: number
    rewards?: number
  },
  createdAt: Date,
  gravity: number,
  contentTags: string[],
  userPreferredTags: string[]
): number {
  const baseScore = calcBaseScore(metrics)
  const rankingScore = calcRankingScore(baseScore, createdAt, gravity)

  // Wilson 置信度加成：点赞率的可信下界
  const wilsonBoost = wilsonScoreLowerBound(metrics.likes, metrics.views)

  // 个性化标签匹配加权
  let tagBoost = 1.0
  if (userPreferredTags.length > 0 && contentTags.length > 0) {
    const lowerUserTags = userPreferredTags.map((t) => t.toLowerCase())
    const matchCount = contentTags.filter((t) => lowerUserTags.includes(t.toLowerCase())).length
    if (matchCount > 0) {
      tagBoost = 1 + (TAG_BOOST_MULTIPLIER - 1) * Math.min(matchCount / 3, 1)
    }
  }

  return rankingScore * (1 + wilsonBoost) * tagBoost
}

// ────────────────────────────────────────────────────────────────────────────────
// 学习树推荐算法
// ────────────────────────────────────────────────────────────────────────────────

export interface LearnNodeRecommendation {
  nodeId: string
  trackId: string
  trackTitle: string
  nodeTitle: string
  reason: 'continue' | 'unlocked' | 'interest_match'
  priority: number
}

/**
 * 学习树路径推荐
 *
 * 推荐策略：
 * 1. 继续学习 — 优先推荐用户正在进行中（前置节点已完成但本节点未完成）的节点
 * 2. 解锁新分支 — 当一个 track 中的连续节点完成后，推荐下一个未完成节点
 * 3. 兴趣匹配 — 根据用户浏览标签匹配学习路径的关键词
 */
export async function recommendLearnPaths(
  app: FastifyInstance,
  userId: string
): Promise<LearnNodeRecommendation[]> {
  const recommendations: LearnNodeRecommendation[] = []

  // 获取所有学习路径及其节点
  const tracks = await app.prisma.learnTrack.findMany({
    include: { nodes: { orderBy: { orderIndex: 'asc' } } },
  })

  // 获取用户的学习进度
  const progressRows = await app.prisma.learnProgress.findMany({
    where: { userId },
  })
  const doneNodeIds = new Set(
    progressRows.filter((p: any) => p.done).map((p: any) => p.nodeId)
  )

  // 获取用户兴趣标签（从浏览历史中提取）
  const userTags = await getUserPreferredTags(app, userId)

  for (const track of tracks) {
    const nodes = track.nodes as Array<{ id: string; title: string; orderIndex: number; description?: string | null }>

    // 找到第一个未完成的节点（继续学习 / 解锁新分支）
    let foundIncomplete = false
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]
      if (doneNodeIds.has(node.id)) continue

      // 检查前置节点是否完成（前一个节点）
      const prevDone = i === 0 || doneNodeIds.has(nodes[i - 1].id)

      if (prevDone) {
        // 如果有已完成的前置节点，说明是"继续学习"
        const hasPriorProgress = i > 0 && doneNodeIds.has(nodes[i - 1].id)
        recommendations.push({
          nodeId: node.id,
          trackId: track.id,
          trackTitle: track.title,
          nodeTitle: node.title,
          reason: hasPriorProgress ? 'continue' : 'unlocked',
          priority: hasPriorProgress ? 100 : 80,
        })
        foundIncomplete = true
        break
      }
    }

    // 如果该 track 没有进行中的节点，检查兴趣匹配
    if (!foundIncomplete && userTags.length > 0) {
      const trackText = `${track.title} ${track.description || ''}`.toLowerCase()
      const matchScore = userTags.filter((tag) => trackText.includes(tag.toLowerCase())).length
      if (matchScore > 0 && nodes.length > 0 && !doneNodeIds.has(nodes[0].id)) {
        recommendations.push({
          nodeId: nodes[0].id,
          trackId: track.id,
          trackTitle: track.title,
          nodeTitle: nodes[0].title,
          reason: 'interest_match',
          priority: 30 + matchScore * 10,
        })
      }
    }
  }

  // 按优先级降序排列
  recommendations.sort((a, b) => b.priority - a.priority)
  return recommendations.slice(0, 10)
}

// ────────────────────────────────────────────────────────────────────────────────
// 用户偏好标签提取
// ────────────────────────────────────────────────────────────────────────────────

/**
 * 从用户的浏览历史和互动记录中提取偏好标签
 *
 * 策略：统计用户最近 30 天内点赞/收藏/评论的帖子的标签，按频次排序取 top 10
 */
export async function getUserPreferredTags(
  app: FastifyInstance,
  userId: string
): Promise<string[]> {
  const cacheKey = `user:tags:${userId}`
  const redis = (app as any).redis

  // 尝试从 Redis 缓存读取
  if (redis) {
    try {
      const cached = await redis.get(cacheKey)
      if (cached) return JSON.parse(cached)
    } catch (_) { /* ignore cache miss */ }
  }

  // 从数据库中提取：用户最近 30 天点赞的帖子标签
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  const likedPosts = await app.prisma.like.findMany({
    where: {
      userId,
      postId: { not: null },
      createdAt: { gte: thirtyDaysAgo },
    },
    select: { post: { select: { tags: true } } },
    take: 100,
  })

  // 统计标签频次
  const tagCount = new Map<string, number>()
  for (const item of likedPosts) {
    const tags = (item.post as any)?.tags as string[] | undefined
    if (tags) {
      for (const tag of tags) {
        tagCount.set(tag.toLowerCase(), (tagCount.get(tag.toLowerCase()) || 0) + 1)
      }
    }
  }

  // 按频次降序取 top 10
  const sorted = [...tagCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag]) => tag)

  // 写入 Redis 缓存（有效期 1 小时）
  if (redis && sorted.length > 0) {
    try {
      await redis.set(cacheKey, JSON.stringify(sorted), 'EX', 3600)
    } catch (_) { /* ignore */ }
  }

  return sorted
}

// ────────────────────────────────────────────────────────────────────────────────
// 定时分数重算 Worker
// ────────────────────────────────────────────────────────────────────────────────

/**
 * 批量重算所有活跃帖子的 score 字段
 *
 * 建议通过 Cron Job 每 5 分钟执行一次
 */
export async function recalculatePostScores(app: FastifyInstance): Promise<number> {
  // 只重算最近 7 天内发布的帖子 + 最近 24 小时有互动的帖子
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

  const posts = await app.prisma.post.findMany({
    where: {
      OR: [
        { publishedAt: { gte: sevenDaysAgo } },
        { updatedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      ],
      reviewStatus: 'approved',
      visibility: 'PUBLIC',
    },
    select: {
      id: true,
      viewsCount: true,
      likesCount: true,
      commentsCount: true,
      collectsCount: true,
      publishedAt: true,
      createdAt: true,
    },
  })

  let updated = 0
  const batchSize = 100

  for (let i = 0; i < posts.length; i += batchSize) {
    const batch = posts.slice(i, i + batchSize)
    const updates = batch.map((post) => {
      const publishedAt = post.publishedAt || post.createdAt
      const baseScore = calcBaseScore({
        views: post.viewsCount,
        likes: post.likesCount,
        comments: post.commentsCount,
        bookmarks: post.collectsCount || 0,
      })
      const rankingScore = calcRankingScore(baseScore, publishedAt, GRAVITY.post)

      return app.prisma.post.update({
        where: { id: post.id },
        data: { score: rankingScore },
      })
    })

    await Promise.all(updates)
    updated += batch.length
  }

  return updated
}

/**
 * 批量重算 Ideas 的热度排名
 */
export async function recalculateIdeaScores(app: FastifyInstance): Promise<number> {
  const ideas = await app.prisma.idea.findMany({
    where: {
      publishedAt: { not: null },
    },
    select: {
      id: true,
      viewsCount: true,
      likesCount: true,
      commentsCount: true,
      forksCount: true,
      rewardsCount: true,
      createdAt: true,
      publishedAt: true,
    },
  })

  let updated = 0
  const batchSize = 100

  for (let i = 0; i < ideas.length; i += batchSize) {
    const batch = ideas.slice(i, i + batchSize)
    const updates = batch.map((idea) => {
      const publishedAt = idea.publishedAt || idea.createdAt
      const baseScore = calcBaseScore({
        views: idea.viewsCount,
        likes: idea.likesCount,
        comments: idea.commentsCount,
        forks: idea.forksCount,
        rewards: idea.rewardsCount,
      })
      const rankingScore = calcRankingScore(baseScore, publishedAt, GRAVITY.idea)

      return app.prisma.idea.update({
        where: { id: idea.id },
        data: { score: rankingScore },
      })
    })

    await Promise.all(updates)
    updated += batch.length
  }

  return updated
}

/**
 * 注册定时重算任务（在应用启动时调用）
 *
 * 每 5 分钟重算一次帖子和 Idea 的 score
 */
export function registerScoreRecalcWorker(app: FastifyInstance): void {
  const INTERVAL_MS = 5 * 60 * 1000 // 5 分钟

  let timer: NodeJS.Timeout | null = null

  const run = async () => {
    try {
      const postCount = await recalculatePostScores(app)
      const ideaCount = await recalculateIdeaScores(app)
      app.log.info(`[RecommendationWorker] 重算完成: ${postCount} 帖子, ${ideaCount} Ideas`)
    } catch (err) {
      app.log.error(err, '[RecommendationWorker] 重算失败')
    }
  }

  // 启动后延迟 30 秒执行第一次，避免启动时数据库压力
  setTimeout(() => {
    run()
    timer = setInterval(run, INTERVAL_MS)
  }, 30_000)

  // 应用关闭时清理定时器
  app.addHook('onClose', () => {
    if (timer) clearInterval(timer)
  })
}

// ────────────────────────────────────────────────────────────────────────────────
// 推荐列表查询（供路由层调用）
// ────────────────────────────────────────────────────────────────────────────────

/**
 * 获取个性化推荐帖子列表
 *
 * 策略：
 * 1. 从 score 排序的帖子中取候选集
 * 2. 根据用户偏好标签进行重排序
 * 3. 多样性控制：同一作者最多连续出现 2 次
 */
export async function getPersonalizedFeed(
  app: FastifyInstance,
  userId: string | null,
  page: number,
  pageSize: number
): Promise<{ items: any[]; total: number; hasMore: boolean }> {
  // 获取用户偏好标签
  const userTags = userId ? await getUserPreferredTags(app, userId) : []

  const where: any = {
    reviewStatus: 'approved',
    visibility: 'PUBLIC',
    publishedAt: { not: null },
  }

  const total = await app.prisma.post.count({ where })

  // 取比需要更多的候选集用于重排序
  const candidateSize = Math.min(pageSize * 3, 60)
  const skip = (page - 1) * pageSize

  const candidates = await app.prisma.post.findMany({
    where,
    skip: Math.max(0, skip - pageSize), // 多取一些用于重排
    take: candidateSize,
    orderBy: [{ score: 'desc' }, { publishedAt: 'desc' }],
    include: {
      author: { select: { id: true, nickname: true, username: true, avatar: true } },
    },
  }) as any[]

  // 如果有用户偏好标签，进行个性化重排序
  let ranked = candidates
  if (userTags.length > 0) {
    ranked = candidates
      .map((post) => {
        const tags = (post.tags as string[]) || []
        const matchCount = tags.filter((t) => userTags.includes(t.toLowerCase())).length
        const personalBoost = matchCount > 0 ? 1 + (TAG_BOOST_MULTIPLIER - 1) * Math.min(matchCount / 3, 1) : 1
        return { ...post, _personalScore: (post.score || 0) * personalBoost }
      })
      .sort((a, b) => b._personalScore - a._personalScore)
  }

  // 多样性控制：同一作者最多连续出现 2 次
  const diversified: typeof ranked = []
  const authorConsecutive = new Map<string, number>()
  let lastAuthorId = ''

  for (const item of ranked) {
    const authorId = item.authorId
    if (authorId === lastAuthorId) {
      const count = (authorConsecutive.get(authorId) || 0) + 1
      authorConsecutive.set(authorId, count)
      if (count > 2) continue // 跳过连续第 3 次
    } else {
      authorConsecutive.clear()
      authorConsecutive.set(authorId, 1)
    }
    lastAuthorId = authorId
    diversified.push(item)
  }

  // 从多样化结果中取当前页
  const pageItems = diversified.slice(0, pageSize)

  return {
    items: pageItems,
    total,
    hasMore: page * pageSize < total,
  }
}

/**
 * 获取混合信息流（帖子 + 视频交叉）
 *
 * 策略：每 3 个帖子穿插 1 个视频
 */
export async function getMixedFeed(
  app: FastifyInstance,
  userId: string | null,
  page: number,
  pageSize: number
): Promise<{ items: any[]; total: number; hasMore: boolean }> {
  // 计算帖子和视频的配额
  const postQuota = Math.ceil(pageSize * 0.75)
  const videoQuota = pageSize - postQuota

  const userTags = userId ? await getUserPreferredTags(app, userId) : []

  // 并行获取帖子和视频
  const [postResult, videos] = await Promise.all([
    getPersonalizedFeed(app, userId, page, postQuota),
    app.prisma.video.findMany({
      where: { publishedAt: { not: null } },
      skip: (page - 1) * videoQuota,
      take: videoQuota,
      orderBy: [{ viewsCount: 'desc' }, { publishedAt: 'desc' }],
      include: { author: { select: { id: true, nickname: true, username: true, avatar: true } } },
    }),
  ])

  // 拉链式混排：每 3 个帖子插入 1 个视频
  const mixed: any[] = []
  let postIdx = 0
  let videoIdx = 0

  while (postIdx < postResult.items.length || videoIdx < videos.length) {
    // 插入 3 个帖子
    for (let j = 0; j < 3 && postIdx < postResult.items.length; j++) {
      mixed.push({ _kind: 'post', ...postResult.items[postIdx] })
      postIdx++
    }
    // 插入 1 个视频
    if (videoIdx < videos.length) {
      mixed.push({ _kind: 'video', ...videos[videoIdx] })
      videoIdx++
    }
  }

  return {
    items: mixed,
    total: postResult.total,
    hasMore: postResult.hasMore,
  }
}
