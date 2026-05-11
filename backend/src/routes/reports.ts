import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publishTrackEvent } from '../services/community-events.js'
import { requireAdmin } from '../lib/admin-guard.js'

const CreateReportBody = z.object({
  targetType: z.enum(['post', 'model', 'dataset', 'tool', 'skill', 'mcp', 'video', 'service', 'idea']),
  targetId: z.string().min(1),
  reason: z.string().min(2).max(50),
  detail: z.string().max(1000).optional(),
})

const ReportQuery = z.object({
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(50).default(20),
})

const AdminReportQuery = z.object({
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(50).default(20),
  status: z.enum(['pending', 'in_review', 'action_taken', 'rejected']).optional(),
  targetType: z.enum(['post', 'model', 'dataset', 'tool', 'skill', 'mcp', 'video', 'service', 'idea']).optional()
})

const AdminActionBody = z.object({
  status: z.enum(['in_review', 'action_taken', 'rejected']),
  resolutionNote: z.string().max(1000).optional(),
  // Optional disciplinary action to apply on the target
  action: z.enum(['none', 'unpublish', 'soft_delete', 'warn_author']).default('none')
})

async function ensureTargetExists(app: FastifyInstance, targetType: string, targetId: string) {
  switch (targetType) {
    case 'POST': {
      const count = await app.prisma.post.count({ where: { id: targetId, deletedAt: null } })
      return count > 0
    }
    case 'MODEL': {
      const count = await app.prisma.model.count({ where: { id: targetId } })
      return count > 0
    }
    case 'DATASET': {
      const count = await app.prisma.dataset.count({ where: { id: targetId } })
      return count > 0
    }
    case 'TOOL': {
      const count = await app.prisma.tool.count({ where: { id: targetId } })
      return count > 0
    }
    case 'SKILL': {
      const count = await app.prisma.skill.count({ where: { id: targetId } })
      return count > 0
    }
    case 'MCP': {
      const count = await app.prisma.mcpServer.count({ where: { id: targetId } })
      return count > 0
    }
    case 'VIDEO': {
      const count = await app.prisma.video.count({ where: { id: targetId } })
      return count > 0
    }
    case 'SERVICE': {
      const count = await app.prisma.service.count({ where: { id: targetId } })
      return count > 0
    }
    case 'IDEA': {
      const count = await app.prisma.idea.count({ where: { id: targetId } })
      return count > 0
    }
    default:
      return false
  }
}

function reportToDto(item: any) {
  return {
    id: item.id,
    targetType: String(item.targetType || '').toLowerCase(),
    targetId: item.targetId,
    reason: item.reason,
    detail: item.detail,
    status: String(item.status || '').toLowerCase(),
    resolutionNote: item.resolutionNote,
    handledAt: item.handledAt,
    createdAt: item.createdAt,
  }
}

export function registerReportRoutes(app: FastifyInstance) {
  app.post('/reports', { preHandler: app.authenticate }, async (req) => {
    const body = CreateReportBody.parse(req.body)
    const targetType = body.targetType.toUpperCase()
    const exists = await ensureTargetExists(app, targetType, body.targetId)
    if (!exists) throw app.httpErrors.notFound('举报目标不存在或已下线')

    const existing = await app.prisma.abuseReport.findFirst({
      where: {
        reporterId: req.user!.sub,
        targetType: targetType as any,
        targetId: body.targetId,
        status: { in: ['PENDING', 'IN_REVIEW'] as any },
      },
    })
    if (existing) {
      return { ok: true, id: existing.id, status: String(existing.status).toLowerCase(), duplicated: true }
    }

    const created = await app.prisma.abuseReport.create({
      data: {
        reporterId: req.user!.sub,
        targetType: targetType as any,
        targetId: body.targetId,
        reason: body.reason,
        detail: body.detail,
      },
    })

    await app.prisma.auditLog.create({
      data: {
        actorId: req.user!.sub,
        entityType: 'abuse-report',
        entityId: created.id,
        action: 'abuse.report.created',
        visibility: 'admin',
        payload: {
          targetType: body.targetType,
          targetId: body.targetId,
          reason: body.reason,
        },
      },
    })

    // 埋点：提交举报
    publishTrackEvent({
      eventName: 'moderation.report.submitted',
      category: 'moderation',
      userId: req.user!.sub,
      properties: { targetType: body.targetType, targetId: body.targetId, reason: body.reason },
      context: { platform: 'api', ip: req.ip },
    }).catch(() => undefined)

    return { ok: true, id: created.id, status: String(created.status).toLowerCase(), duplicated: false }
  })

  app.get('/reports/mine', { preHandler: app.authenticate }, async (req) => {
    const q = ReportQuery.parse(req.query)
    const where = { reporterId: req.user!.sub }
    const [total, items] = await Promise.all([
      app.prisma.abuseReport.count({ where }),
      app.prisma.abuseReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(reportToDto),
    }
  })

  // ===== Admin / Moderator endpoints =====

  app.get('/admin/reports', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const q = AdminReportQuery.parse(req.query)
    const where: any = {}
    if (q.status) where.status = q.status.toUpperCase()
    if (q.targetType) where.targetType = q.targetType.toUpperCase()

    const [total, items] = await Promise.all([
      app.prisma.abuseReport.count({ where }),
      app.prisma.abuseReport.findMany({
        where,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          reporter: { select: { id: true, nickname: true, username: true, avatar: true } },
          reviewer: { select: { id: true, nickname: true, username: true, avatar: true } }
        }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((item: any) => ({
        ...reportToDto(item),
        reporter: item.reporter,
        reviewer: item.reviewer
      }))
    }
  })

  app.get('/admin/reports/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const { id } = req.params as { id: string }
    const report = await app.prisma.abuseReport.findUnique({
      where: { id },
      include: {
        reporter: { select: { id: true, nickname: true, username: true, avatar: true } },
        reviewer: { select: { id: true, nickname: true, username: true, avatar: true } }
      }
    })
    if (!report) throw app.httpErrors.notFound('举报不存在')

    // Resolve target preview (best-effort; some types may not have a stable preview)
    let targetPreview: any = null
    const targetId = report.targetId
    const t = String(report.targetType)
    if (t === 'POST') {
      targetPreview = await app.prisma.post.findUnique({
        where: { id: targetId },
        select: { id: true, title: true, excerpt: true, authorId: true, visibility: true, deletedAt: true, reviewStatus: true }
      })
    } else if (t === 'SERVICE') {
      targetPreview = await app.prisma.service.findUnique({
        where: { id: targetId },
        select: { id: true, title: true, description: true, authorId: true, status: true, reviewStatus: true }
      })
    } else if (t === 'VIDEO') {
      targetPreview = await app.prisma.video.findUnique({
        where: { id: targetId },
        select: { id: true, title: true, description: true, authorId: true }
      }).catch(() => null)
    }

    return { ...reportToDto(report), reporter: report.reporter, reviewer: report.reviewer, targetPreview }
  })

  app.post('/admin/reports/:id/action', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user as any)
    const { id } = req.params as { id: string }
    const body = AdminActionBody.parse(req.body)
    const moderatorId = req.user!.sub

    const report = await app.prisma.abuseReport.findUnique({ where: { id } })
    if (!report) throw app.httpErrors.notFound('举报不存在')
    if (String(report.status) === 'ACTION_TAKEN' || String(report.status) === 'REJECTED') {
      throw app.httpErrors.badRequest('举报已结案，无法再次处理')
    }

    const nextStatus = body.status.toUpperCase()

    // Apply disciplinary action against the target when action_taken
    let appliedAction: string | null = null
    if (nextStatus === 'ACTION_TAKEN' && body.action !== 'none') {
      const targetType = String(report.targetType)
      const targetId = report.targetId
      if (body.action === 'unpublish' || body.action === 'soft_delete') {
        if (targetType === 'POST') {
          await app.prisma.post.update({
            where: { id: targetId },
            data: body.action === 'soft_delete'
              ? { deletedAt: new Date(), reviewStatus: 'rejected', reviewNote: body.resolutionNote ?? null }
              : { visibility: 'UNLISTED' as any, reviewStatus: 'rejected', reviewNote: body.resolutionNote ?? null }
          }).catch(() => undefined)
          appliedAction = body.action
        } else if (targetType === 'SERVICE') {
          await app.prisma.service.update({
            where: { id: targetId },
            data: { status: 'REJECTED' as any, reviewStatus: 'rejected', reviewNote: body.resolutionNote ?? null }
          }).catch(() => undefined)
          appliedAction = body.action
        }
      } else if (body.action === 'warn_author') {
        appliedAction = 'warn_author'
      }
    }

    const updated = await app.prisma.abuseReport.update({
      where: { id },
      data: {
        status: nextStatus as any,
        reviewerId: moderatorId,
        resolutionNote: body.resolutionNote,
        handledAt: ['ACTION_TAKEN', 'REJECTED'].includes(nextStatus) ? new Date() : null
      }
    })

    // Audit log
    await app.prisma.auditLog.create({
      data: {
        actorId: moderatorId,
        entityType: 'abuse-report',
        entityId: id,
        action: `abuse.report.${body.status}`,
        visibility: 'admin',
        payload: {
          previousStatus: String(report.status),
          nextStatus,
          targetType: String(report.targetType),
          targetId: report.targetId,
          appliedAction: appliedAction ?? body.action,
          resolutionNote: body.resolutionNote ?? null
        }
      }
    }).catch(() => undefined)

    // Notify reporter when the case is closed
    if (['ACTION_TAKEN', 'REJECTED'].includes(nextStatus)) {
      const verdict = nextStatus === 'ACTION_TAKEN' ? '已采纳，对内容采取相应处理' : '经审核后未受理'
      await app.prisma.notification.create({
        data: {
          userId: report.reporterId,
          type: 'SYSTEM',
          title: `举报处理结果：${verdict}`,
          body: body.resolutionNote || `我们已审核你提交的举报（${String(report.targetType).toLowerCase()}），结果：${verdict}。`,
          refUrl: '/me/reports',
          metadata: {
            reportId: id,
            verdict: nextStatus,
            resolutionNote: body.resolutionNote ?? null
          }
        }
      }).catch(() => undefined)
    }

    publishTrackEvent({
      eventName: 'moderation.report.actioned',
      category: 'moderation',
      userId: moderatorId,
      properties: {
        reportId: id,
        nextStatus,
        appliedAction: appliedAction ?? body.action,
        targetType: String(report.targetType)
      }
    }).catch(() => undefined)

    return {
      ok: true,
      report: reportToDto(updated),
      appliedAction
    }
  })
}
