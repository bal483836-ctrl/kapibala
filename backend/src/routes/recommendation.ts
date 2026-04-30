/**
 * 推荐系统 API 路由
 *
 * 提供：
 * - GET /recommendations/feed — 个性化混合信息流
 * - GET /recommendations/posts — 个性化帖子推荐
 * - GET /recommendations/learn — 学习路径推荐
 * - POST /recommendations/recalculate — 手动触发分数重算（管理员）
 */

import type { FastifyInstance } from 'fastify'
import {
  getPersonalizedFeed,
  getMixedFeed,
  recommendLearnPaths,
  recalculatePostScores,
  recalculateIdeaScores,
} from '../services/recommendation.js'

export function registerRecommendationRoutes(app: FastifyInstance) {
  /**
   * 个性化混合信息流（帖子 + 视频拉链式混排）
   *
   * 当用户已登录时，根据其偏好标签进行个性化排序；
   * 未登录时，退化为全局热度排序。
   */
  app.get('/recommendations/feed', { preHandler: app.optionalAuth }, async (req) => {
    const query = req.query as Record<string, string>
    const page = Math.max(1, parseInt(query.page || '1', 10))
    const pageSize = Math.min(50, Math.max(1, parseInt(query.pageSize || '20', 10)))
    const userId = req.user?.sub || null

    return getMixedFeed(app, userId, page, pageSize)
  })

  /**
   * 个性化帖子推荐（纯帖子，不混入视频）
   */
  app.get('/recommendations/posts', { preHandler: app.optionalAuth }, async (req) => {
    const query = req.query as Record<string, string>
    const page = Math.max(1, parseInt(query.page || '1', 10))
    const pageSize = Math.min(50, Math.max(1, parseInt(query.pageSize || '20', 10)))
    const userId = req.user?.sub || null

    return getPersonalizedFeed(app, userId, page, pageSize)
  })

  /**
   * 学习路径推荐
   *
   * 根据用户当前学习进度和兴趣标签，推荐下一步应该学习的节点。
   */
  app.get('/recommendations/learn', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const recommendations = await recommendLearnPaths(app, userId)

    return {
      items: recommendations,
      total: recommendations.length,
    }
  })

  /**
   * 手动触发分数重算（仅管理员可用）
   *
   * 正常情况下由后台 Worker 自动每 5 分钟执行，
   * 此接口用于管理员手动触发或调试。
   */
  app.post('/recommendations/recalculate', { preHandler: app.authenticate }, async (req) => {
    // 检查管理员权限
    const user = await app.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { role: true },
    })
    if (!user || !['ADMIN', 'MODERATOR'].includes(user.role)) {
      throw app.httpErrors.forbidden('仅管理员可执行此操作')
    }

    const [postCount, ideaCount] = await Promise.all([
      recalculatePostScores(app),
      recalculateIdeaScores(app),
    ])

    return {
      success: true,
      message: `重算完成: ${postCount} 帖子, ${ideaCount} Ideas`,
      postCount,
      ideaCount,
    }
  })
}
