/**
 * 反馈路由模块
 * 模块职责：用户提交意见反馈与管理员回复处理
 * 主要端点分类：
 *   - 用户端：/feedback（提交）、/feedback/mine（查看）
 *   - 管理端：/admin/feedback、/admin/feedback/:id、/admin/feedback/:id/reply、/admin/feedback/:id/status
 * 涉及表/服务：UserFeedback、Notification、DirectMessage
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

const CreateFeedbackBody = z.object({
  category: z.enum(['feature', 'bug', 'ux', 'other']).default('feature'),
  content: z.string().min(5).max(2000),
})

const FeedbackListQuery = z.object({
  page:     z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(50).default(20),
  status:   z.string().optional(),
  category: z.string().optional(),
})

const AdminReplyBody = z.object({
  replyType: z.enum(['notification', 'dm']),
  message:   z.string().min(1).max(2000),
  status:    z.enum(['pending', 'in_review', 'replied', 'closed']).optional(),
  adminNote: z.string().max(500).optional(),
})

// 中文摘要：把反馈实体转换成对外 DTO 结构
function feedbackToDto(fb: any) {
  return {
    id:        fb.id,
    category:  fb.category,
    content:   fb.content,
    status:    fb.status,
    adminNote: fb.adminNote,
    createdAt: fb.createdAt,
    updatedAt: fb.updatedAt,
    author:    fb.author
      ? {
          id:       fb.author.id,
          username: fb.author.username,
          nickname: fb.author.nickname,
          avatar:   fb.author.avatar,
        }
      : null,
  }
}

/** 检查 userFeedback 模型是否可用（表是否已创建） */
function ensureFeedbackModel(app: FastifyInstance) {
  if (!(app.prisma as any).userFeedback) {
    throw Object.assign(
      new Error('UserFeedback 表不存在，请执行 prisma migrate deploy 创建数据库表'),
      { statusCode: 503 }
    )
  }
}

/** 统一捕获 Prisma P2021 错误（表不存在） */
function handlePrismaError(err: any): never {
  if (err?.code === 'P2021' || err?.message?.includes('does not exist in the current database')) {
    throw Object.assign(
      new Error('UserFeedback 表不存在，请执行 prisma migrate deploy'),
      { statusCode: 503 }
    )
  }
  throw err
}

export function registerFeedbackRoutes(app: FastifyInstance) {
  /* ── 用户提交反馈（可匿名，未登录也可提交） ── */
  app.post('/feedback', async (req) => {
    ensureFeedbackModel(app)

    // 尝试验证 token，失败则视为匿名
    let authorId: string | null = null
    try {
      await req.jwtVerify()
      authorId = (req as any).user?.sub ?? null
    } catch (_) { /* 匿名提交 */ }

    const body = CreateFeedbackBody.parse(req.body)
    try {
      const fb = await app.prisma.userFeedback.create({
        data: {
          authorId: authorId ?? undefined,
          category: body.category,
          content:  body.content,
        },
      })
      return { ok: true, id: fb.id }
    } catch (err: any) {
      return handlePrismaError(err)
    }
  })

  /* ── 用户查看自己的反馈列表 ── */
  app.get('/feedback/mine', { preHandler: app.authenticate }, async (req) => {
    ensureFeedbackModel(app)

    const q = FeedbackListQuery.parse(req.query)
    const where = { authorId: req.user!.sub }
    try {
      const [total, items] = await Promise.all([
        app.prisma.userFeedback.count({ where }),
        app.prisma.userFeedback.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        }),
      ])
      return {
        total,
        page: q.page,
        pageSize: q.pageSize,
        hasMore: q.page * q.pageSize < total,
        items: items.map(feedbackToDto),
      }
    } catch (err: any) {
      return handlePrismaError(err)
    }
  })

  /* ── 管理员获取反馈列表 ── */
  app.get('/admin/feedback', { preHandler: app.authenticate }, async (req) => {
    ensureFeedbackModel(app)

    // 管理员权限检查
    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { role: true } })
    if (!user || !['ADMIN', 'MODERATOR'].includes(user.role)) throw app.httpErrors.forbidden('无权访问')

    const q = FeedbackListQuery.parse(req.query)
    const where: any = {}
    if (q.status && q.status !== 'all') where.status = q.status
    if (q.category && q.category !== 'all') where.category = q.category

    try {
      const [total, items] = await Promise.all([
        app.prisma.userFeedback.count({ where }),
        app.prisma.userFeedback.findMany({
          where,
          orderBy: [
            // pending 优先
            { status: 'asc' },
            { createdAt: 'desc' },
          ],
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
          include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        }),
      ])
      return {
        total,
        page: q.page,
        pageSize: q.pageSize,
        hasMore: q.page * q.pageSize < total,
        items: items.map(feedbackToDto),
      }
    } catch (err: any) {
      return handlePrismaError(err)
    }
  })

  /* ── 管理员获取反馈详情 ── */
  app.get('/admin/feedback/:id', { preHandler: app.authenticate }, async (req) => {
    ensureFeedbackModel(app)

    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { role: true } })
    if (!user || !['ADMIN', 'MODERATOR'].includes(user.role)) throw app.httpErrors.forbidden('无权访问')

    const { id } = req.params as { id: string }
    try {
      const fb = await app.prisma.userFeedback.findUnique({
        where: { id },
        include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } },
      })
      if (!fb) throw app.httpErrors.notFound('反馈不存在')
      return { item: feedbackToDto(fb) }
    } catch (err: any) {
      if (err.statusCode) throw err // 已是 HTTP 错误，直接抛出
      return handlePrismaError(err)
    }
  })

  /* ── 管理员回复反馈（私信 or 通知） ── */
  app.post('/admin/feedback/:id/reply', { preHandler: app.authenticate }, async (req) => {
    ensureFeedbackModel(app)

    const adminUser = await app.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { id: true, role: true, nickname: true, username: true },
    })
    if (!adminUser || !['ADMIN', 'MODERATOR'].includes(adminUser.role)) throw app.httpErrors.forbidden('无权操作')

    const { id } = req.params as { id: string }
    const body = AdminReplyBody.parse(req.body)

    try {
      const fb = await app.prisma.userFeedback.findUnique({
        where: { id },
        include: { author: { select: { id: true, nickname: true, username: true } } },
      })
      if (!fb) throw app.httpErrors.notFound('反馈不存在')

      // 更新反馈状态和备注
      const newStatus = body.status ?? (fb.status === 'pending' ? 'replied' : fb.status)
      await app.prisma.userFeedback.update({
        where: { id },
        data: {
          status:    newStatus,
          adminNote: body.adminNote ?? fb.adminNote,
        },
      })

      // 如果有作者，发送回复
      if (fb.authorId && fb.author) {
        const categoryLabel: Record<string, string> = {
          feature: '功能建议',
          bug:     'Bug 反馈',
          ux:      '体验优化',
          other:   '其他反馈',
        }
        const label = categoryLabel[fb.category] || '反馈'
        const excerpt = fb.content.length > 30 ? fb.content.slice(0, 30) + '…' : fb.content

        if (body.replyType === 'notification') {
          // 站内通知
          await app.prisma.notification.create({
            data: {
              userId: fb.authorId,
              type:   'SYSTEM',
              title:  `你的${label}已收到官方回复`,
              body:   body.message,
              refUrl: '/profile?tab=feedback',
              metadata: {
                feedbackId: id,
                excerpt,
                replyFrom: adminUser.nickname || adminUser.username,
              },
            },
          })
        } else {
          // 私信（DM）
          const adminId = adminUser.id
          const recipientId = fb.authorId
          await app.prisma.directMessage.create({
            data: {
              authorId:    adminId,
              recipientId: recipientId,
              content:     `【关于你的${label}反馈】\n> ${excerpt}\n\n${body.message}`,
            },
          })
          // 广播 WebSocket 更新（如果有连接）
          try {
            const { broadcastInboxUpdate } = await import('../services/ws-broadcast.js').catch(() => ({ broadcastInboxUpdate: null }))
            if (broadcastInboxUpdate) {
              await (broadcastInboxUpdate as any)(recipientId)
            }
          } catch (_) { /* 非关键路径 */ }
        }
      }

      return { ok: true, status: newStatus }
    } catch (err: any) {
      if (err.statusCode) throw err
      return handlePrismaError(err)
    }
  })

  /* ── 管理员更新反馈状态（不发回复） ── */
  app.patch('/admin/feedback/:id/status', { preHandler: app.authenticate }, async (req) => {
    ensureFeedbackModel(app)

    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { role: true } })
    if (!user || !['ADMIN', 'MODERATOR'].includes(user.role)) throw app.httpErrors.forbidden('无权操作')

    const { id } = req.params as { id: string }
    const { status, adminNote } = z.object({
      status:    z.enum(['pending', 'in_review', 'replied', 'closed']),
      adminNote: z.string().max(500).optional(),
    }).parse(req.body)

    try {
      const updated = await app.prisma.userFeedback.update({
        where: { id },
        data: { status, adminNote },
        include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } },
      })
      return { item: feedbackToDto(updated) }
    } catch (err: any) {
      if (err.statusCode) throw err
      return handlePrismaError(err)
    }
  })
}
