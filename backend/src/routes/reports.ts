import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publishTrackEvent } from '../services/community-events.js'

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
}
