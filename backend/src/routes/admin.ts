import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { nanoid } from 'nanoid'
import { createWriteStream, promises as fsp } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { env } from '../config/index.js'
import { publicUser } from '../services/auth.js'
import { publishTrackEvent } from '../services/community-events.js'
import { publishGlobalRealtimeEvent } from './ws.js'

type AdminActor = { sub: string; role?: string }

type DailyPoint = {
  date: string
  label: string
  count: number
}

function ensureAdmin(user: { role?: string } | null | undefined) {
  return ['ADMIN', 'MODERATOR'].includes(String(user?.role || '').toUpperCase())
}

function requireAdmin(app: FastifyInstance, user: AdminActor | undefined) {
  if (!ensureAdmin(user)) throw app.httpErrors.forbidden('仅管理员可访问')
}

type AnnouncementConfigSource = {
  id: string
  title: string
  contentMarkdown?: string | null
  excerpt?: string | null
}

function announcementToSiteConfig(post: AnnouncementConfigSource) {
  return {
    id: post.id,
    title: post.title,
    content: post.contentMarkdown || post.excerpt || '',
    source: 'admin-announcement',
  }
}

async function broadcastSiteConfigUpdate(key: string, value: unknown, updatedAt: Date | string | null) {
  try {
    await publishGlobalRealtimeEvent({
      type: 'site-config.updated',
      key,
      value,
      updatedAt: updatedAt ? new Date(updatedAt).toISOString() : null,
    })
  } catch {
    // Realtime refresh is best-effort; API write remains the source of truth.
  }
}

async function upsertAnnouncementSiteConfig(app: FastifyInstance, post: AnnouncementConfigSource, updatedBy: string) {
  const value = announcementToSiteConfig(post)
  const config = await app.prisma.siteConfig.upsert({
    where: { key: 'announcement' },
    update: { value, updatedBy },
    create: { key: 'announcement', value, updatedBy },
  })
  await broadcastSiteConfigUpdate('announcement', config.value, config.updatedAt)
  return config
}

async function syncLatestPublishedAnnouncementConfig(app: FastifyInstance, updatedBy: string, fallback?: AnnouncementConfigSource | null) {
  const latest = fallback || await app.prisma.post.findFirst({
    where: { type: 'ANNOUNCEMENT', visibility: 'PUBLIC', deletedAt: null },
    orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
  })

  if (latest) {
    await upsertAnnouncementSiteConfig(app, latest, updatedBy)
    return
  }

  const value = { title: '', content: '', source: 'admin-announcement' }
  const config = await app.prisma.siteConfig.upsert({
    where: { key: 'announcement' },
    update: { value, updatedBy },
    create: { key: 'announcement', value, updatedBy },
  })
  await broadcastSiteConfigUpdate('announcement', config.value, config.updatedAt)
}

function toDateLabel(date: Date) {
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${month}/${day}`
}

function startOfDay(date: Date) {
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  return target
}

function daysAgo(days: number) {
  const target = new Date()
  target.setDate(target.getDate() - days)
  return startOfDay(target)
}

function buildDailySeries(items: Array<Date | string>, days: number): DailyPoint[] {
  const start = daysAgo(days - 1)
  const counters = new Map<string, number>()
  for (let i = 0; i < days; i += 1) {
    const cursor = new Date(start)
    cursor.setDate(start.getDate() + i)
    counters.set(startOfDay(cursor).toISOString(), 0)
  }

  for (const raw of items) {
    const date = startOfDay(new Date(raw))
    if (date >= start) {
      const key = date.toISOString()
      counters.set(key, (counters.get(key) || 0) + 1)
    }
  }

  return [...counters.entries()].map(([iso, count]) => {
    const date = new Date(iso)
    return {
      date: iso,
      label: toDateLabel(date),
      count,
    }
  })
}

function sumSeries(items: Array<{ amount?: Prisma.Decimal | number | null; createdAt: Date | string }>, days: number) {
  const start = daysAgo(days - 1)
  const counters = new Map<string, number>()
  for (let i = 0; i < days; i += 1) {
    const cursor = new Date(start)
    cursor.setDate(start.getDate() + i)
    counters.set(startOfDay(cursor).toISOString(), 0)
  }

  for (const item of items) {
    const date = startOfDay(new Date(item.createdAt))
    if (date >= start) {
      const key = date.toISOString()
      const current = counters.get(key) || 0
      counters.set(key, current + Number(item.amount || 0))
    }
  }

  return [...counters.entries()].map(([iso, amount]) => ({
    date: iso,
    label: toDateLabel(new Date(iso)),
    amount: Math.round(amount * 100) / 100,
  }))
}

function serializeAdminUser(user: any) {
  return {
    ...publicUser(user),
    status: user.deletedAt ? 'suspended' : 'active',
    deletedAt: user.deletedAt,
    lastLoginAt: user.lastLoginAt,
    verification: user.verification
      ? {
          status: String(user.verification.status || '').toLowerCase(),
          reviewStatus: String(user.verification.reviewStatus || '').toLowerCase(),
          reviewedAt: user.verification.reviewedAt,
        }
      : null,
    wallet: user.wallet
      ? {
          cash: Number(user.wallet.cashCny || 0),
          frozen: Number(user.wallet.frozenCny || 0),
          available: Number(user.wallet.cashCny || 0) - Number(user.wallet.frozenCny || 0),
          points: user.wallet.points || 0,
        }
      : null,
    counts: {
      posts: user._count?.posts || 0,
      notes: user._count?.notes || 0,
      bankAccounts: user._count?.bankAccounts || 0,
      withdrawalRequests: user._count?.withdrawalRequests || 0,
    },
  }
}

function serializePost(post: any) {
  return {
    id: post.id,
    sourceType: 'post',
    title: post.title,
    excerpt: post.excerpt,
    type: String(post.type || '').toLowerCase(),
    category: post.category,
    cover: post.cover ?? null,
    tags: post.tags || [],
    visibility: String(post.visibility || '').toLowerCase(),
    featured: Boolean(post.featured),
    pinned: Boolean(post.pinned),
    status: post.deletedAt ? 'removed' : String(post.visibility || '').toUpperCase() === 'PRIVATE' ? 'hidden' : 'published',
    reviewStatus: post.reviewStatus || null,
    score: post.score,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    publishedAt: post.publishedAt,
    deletedAt: post.deletedAt,
    metrics: {
      likes: post.likesCount ?? 0,
      views: post.viewsCount ?? 0,
      collects: post.collectsCount ?? 0,
      comments: post.commentsCount ?? 0,
      rewards: post.rewardsCount ?? 0,
      rewardPoints: post.rewardPoints ?? 0,
      rewardAmount: post.rewardAmount != null ? Number(post.rewardAmount) : 0,
    },
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username,
          nickname: post.author.nickname,
          avatar: post.author.avatar,
        }
      : null,
    noteLinkCount: post.noteSources?.length || 0,
  }
}

/** Extended serializer that includes the full body + counters — used by single-item detail endpoints */
function serializePostDetail(post: any) {
  return {
    ...serializePost(post),
    contentMarkdown: post.contentMarkdown ?? '',
    contentHtml: post.contentHtml ?? '',
    cover: post.cover ?? null,
    tags: post.tags || [],
    commentsCount: post.commentsCount ?? 0,
    likesCount: post.likesCount ?? 0,
    collectsCount: post.collectsCount ?? 0,
    viewsCount: post.viewsCount ?? 0,
    rewardsCount: post.rewardsCount ?? 0,
    rewardPoints: post.rewardPoints ?? 0,
    rewardAmount: post.rewardAmount != null ? Number(post.rewardAmount) : 0,
  }
}

function serializeNote(note: any) {
  return {
    id: note.id,
    sourceType: 'note',
    title: note.title,
    tags: note.tags || [],
    isPublic: Boolean(note.isPublic),
    pinned: Boolean(note.pinned),
    wordCount: note.wordCount || 0,
    status: note.isPublic ? 'published' : 'private',
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    owner: note.owner
      ? {
          id: note.owner.id,
          username: note.owner.username,
          nickname: note.owner.nickname,
          avatar: note.owner.avatar,
        }
      : null,
    publishLinks: (note.publishLinks || []).map((item: any) => ({
      id: item.id,
      postId: item.postId,
      status: item.status,
      createdAt: item.createdAt,
    })),
  }
}

/** Extended serializer that includes the full body — used by single-note detail endpoint */
function serializeNoteDetail(note: any) {
  return {
    ...serializeNote(note),
    contentMarkdown: note.contentMarkdown ?? '',
    contentHtml: note.contentHtml ?? '',
  }
}

function serializeVerification(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    realName: record.realName,
    idType: record.idType,
    idNumberMasked: record.idNumberMasked,
    status: String(record.status || '').toLowerCase(),
    reviewStatus: String(record.reviewStatus || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
  }
}

function serializeBankAccount(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    bankName: record.bankName,
    bankCode: record.bankCode,
    cardHolderName: record.cardHolderName,
    cardMasked: `**** **** **** ${record.cardLast4}`,
    cardLast4: record.cardLast4,
    phoneReserved: record.phoneReserved,
    status: String(record.status || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    isDefault: Boolean(record.isDefault),
    verified: Boolean(record.verified),
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
  }
}

function serializeWithdrawal(record: any) {
  return {
    id: record.id,
    userId: record.userId,
    amount: Number(record.amount || 0),
    status: String(record.status || '').toLowerCase(),
    riskDecision: String(record.riskDecision || '').toLowerCase(),
    requestedAt: record.requestedAt,
    reviewedAt: record.reviewedAt,
    processedAt: record.processedAt,
    rejectReason: record.rejectReason,
    riskReason: record.riskReason,
    failureReason: record.failureReason,
    transactionId: record.transactionId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    user: record.user
      ? {
          id: record.user.id,
          username: record.user.username,
          nickname: record.user.nickname,
          avatar: record.user.avatar,
        }
      : null,
    bankAccount: record.bankAccount
      ? {
          id: record.bankAccount.id,
          bankName: record.bankAccount.bankName,
          cardMasked: `**** **** **** ${record.bankAccount.cardLast4}`,
          cardLast4: record.bankAccount.cardLast4,
        }
      : null,
  }
}

function serializeOrder(order: any) {
  return {
    id: order.id,
    amount: Number(order.amount || 0),
    status: String(order.status || '').toLowerCase(),
    requirement: order.requirement,
    deliverable: order.deliverable,
    rating: order.rating,
    review: order.review,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    service: order.service
      ? {
          id: order.service.id,
          title: order.service.title,
          category: order.service.category,
        }
      : null,
    buyer: order.buyer
      ? {
          id: order.buyer.id,
          username: order.buyer.username,
          nickname: order.buyer.nickname,
          avatar: order.buyer.avatar,
        }
      : null,
    seller: order.seller
      ? {
          id: order.seller.id,
          username: order.seller.username,
          nickname: order.seller.nickname,
          avatar: order.seller.avatar,
        }
      : null,
  }
}

function moderationStatusFromProjection(projection?: { visibility?: string | null; payload?: unknown } | null) {
  const payload = (projection?.payload && typeof projection.payload === 'object') ? projection.payload as Record<string, unknown> : null
  const action = String(payload?.moderationAction || '').toLowerCase()
  if (action === 'pending') return 'pending'
  if (action === 'reject') return 'rejected'
  if (action === 'pause') return 'paused'
  if (projection?.visibility && String(projection.visibility).toUpperCase() !== 'PUBLIC') return 'paused'
  return null
}

async function loadResourceModerationMap(app: FastifyInstance, sourceType: string, ids: string[]) {
  if (!ids.length) return new Map<string, { status: string | null }>()
  const rows = await app.prisma.searchProjection.findMany({
    where: { sourceType, sourceId: { in: ids } },
    select: { sourceId: true, visibility: true, payload: true },
  }).catch(() => [])

  return new Map(rows.map((row) => [row.sourceId, { status: moderationStatusFromProjection(row) }]))
}

function serializeResource(item: any, sourceType: string, moderation?: { status: string | null } | null) {
  const title = item.displayName || item.title || item.name || '未命名资源'
  const subtitle = item.description || item.tagline || ''
  const derivedStatus = sourceType === 'service'
    ? String(item.status || '').toLowerCase()
    : sourceType === 'video'
      ? (item.publishedAt ? 'published' : 'draft')
      : 'published'
  const baseStatus = moderation?.status || derivedStatus

  return {
    id: item.id,
    sourceType,
    title,
    subtitle,
    category: item.category || item.license || item.modality || item.format || item.status || null,
    tags: item.tags || [],
    status: baseStatus,
    cover: item.cover || item.thumbnail || item.icon || null,
    featured: Boolean(item.featured),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    metrics: {
      downloads: item.downloadsCount || 0,
      likes: item.likesCount || 0,
      views: item.viewsCount || 0,
      orders: item.ordersCount || 0,
      collects: item.collectsCount || item.bookmarksCount || 0,
      forks: item.forksCount || 0,
      comments: item.commentsCount || item.reviewsCount || 0,
      rewards: item.rewardPoints || 0,
      price: Number(item.price || 0),
    },
    author: item.author
      ? {
          id: item.author.id,
          username: item.author.username,
          nickname: item.author.nickname,
          avatar: item.author.avatar,
        }
      : null,
  }
}

async function upsertResourceProjection(app: FastifyInstance, input: {
  sourceType: string
  sourceId: string
  ownerId?: string | null
  title: string
  excerpt?: string | null
  tags?: string[]
  visibility: 'PUBLIC' | 'PRIVATE'
  moderationAction: 'approve' | 'reject' | 'pause' | 'publish' | 'suggest'
  reason?: string | null
}) {
  await app.prisma.searchProjection.upsert({
    where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } },
    create: {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      ownerId: input.ownerId || null,
      title: input.title,
      excerpt: input.excerpt || null,
      tags: input.tags || [],
      visibility: input.visibility,
      payload: {
        moderationAction: input.moderationAction,
        moderationReason: input.reason || null,
        moderatedAt: new Date().toISOString(),
      },
    },
    update: {
      ownerId: input.ownerId || null,
      title: input.title,
      excerpt: input.excerpt || null,
      tags: input.tags || [],
      visibility: input.visibility,
      payload: {
        moderationAction: input.moderationAction,
        moderationReason: input.reason || null,
        moderatedAt: new Date().toISOString(),
      },
    },
  })
}

function buildResourcePath(type: string, item: any) {
  if (type === 'tool') return `/plaza/tools/${item.slug || item.id}`
  if (type === 'mcp') return `/plaza/mcp/${item.slug || item.id}`
  if (type === 'idea') return `/idea/${item.slug || item.id}`
  return `/plaza/${type}s/${item.id}`
}

async function loadModeratableResource(app: FastifyInstance, type: string, id: string) {
  if (type === 'model') return app.prisma.model.findUnique({ where: { id }, include: { author: true } })
  if (type === 'dataset') return app.prisma.dataset.findUnique({ where: { id }, include: { author: true } })
  if (type === 'tool') return app.prisma.tool.findUnique({ where: { id }, include: { author: true } })
  if (type === 'skill') return app.prisma.skill.findUnique({ where: { id }, include: { author: true } })
  if (type === 'mcp') return app.prisma.mcpServer.findUnique({ where: { id }, include: { author: true } })
  if (type === 'video') return app.prisma.video.findUnique({ where: { id }, include: { author: true } })
  if (type === 'service') return app.prisma.service.findUnique({ where: { id }, include: { author: true } })
  if (type === 'idea') return app.prisma.idea.findUnique({ where: { id }, include: { author: true } })
  return null
}

async function updateModeratableVideo(app: FastifyInstance, id: string, publish: boolean) {
  return app.prisma.video.update({
    where: { id },
    data: { publishedAt: publish ? new Date() : null },
    include: { author: true },
  })
}

function normalizeResourceReviewStatus(action: 'approve' | 'reject' | 'pause' | 'publish' | 'suggest') {
  if (action === 'reject') return 'rejected'
  if (action === 'pause') return 'paused'
  if (action === 'suggest') return 'suggested'
  return 'published'
}

function normalizeResourceProjectionVisibility(action: 'approve' | 'reject' | 'pause' | 'publish' | 'suggest'): 'PUBLIC' | 'PRIVATE' {
  return action === 'approve' || action === 'publish' ? 'PUBLIC' : 'PRIVATE'
}

function matchesResourceStatus(status: string, filter: string) {
  if (filter === 'all') return true
  return status === filter
}

function resourceListBucket<T extends { id: string }>(app: FastifyInstance, sourceType: string, items: T[], mapper: (item: T, moderation?: { status: string | null } | null) => any) {
  return loadResourceModerationMap(app, sourceType, items.map((item) => item.id)).then((moderationMap) => items.map((item) => mapper(item, moderationMap.get(item.id))))
}

function serializeAbuseReport(report: any) {
  return {
    id: report.id,
    targetType: String(report.targetType || '').toLowerCase(),
    targetId: report.targetId,
    reason: report.reason,
    detail: report.detail,
    status: String(report.status || '').toLowerCase(),
    resolutionNote: report.resolutionNote,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    handledAt: report.handledAt,
    reporter: report.reporter
      ? {
          id: report.reporter.id,
          username: report.reporter.username,
          nickname: report.reporter.nickname,
          avatar: report.reporter.avatar,
        }
      : null,
    reviewer: report.reviewer
      ? {
          id: report.reviewer.id,
          username: report.reviewer.username,
          nickname: report.reviewer.nickname,
          avatar: report.reviewer.avatar,
        }
      : null,
    target: report.target || null,
  }
}

async function createAuditLog(app: FastifyInstance, payload: {
  actorId?: string
  entityType: string
  entityId: string
  action: string
  visibility?: string
  payload?: Prisma.InputJsonValue
}) {
  await app.prisma.auditLog.create({
    data: {
      actorId: payload.actorId,
      entityType: payload.entityType,
      entityId: payload.entityId,
      action: payload.action,
      visibility: payload.visibility || 'admin',
      payload: payload.payload,
    }
  })
}

async function notifyUser(app: FastifyInstance, userId: string, title: string, body: string, refUrl?: string, metadata?: Prisma.InputJsonValue) {
  await app.prisma.notification.create({
    data: {
      userId,
      type: 'SYSTEM',
      title,
      body,
      refUrl,
      metadata,
    }
  })
}

async function applyWithdrawalDecision(
  app: FastifyInstance,
  request: any,
  actorId: string,
  decision: 'approve' | 'reject' | 'process' | 'success' | 'fail' | 'risk_block',
  reason?: string,
) {
  return app.prisma.$transaction(async (prismaTx) => {
    if (decision === 'approve') {
      return prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'APPROVED', reviewedAt: new Date(), reviewerId: actorId, rejectReason: null, riskReason: null }
      })
        .then(async (updated) => {
          await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'APPROVE', fromStatus: request.status, toStatus: 'APPROVED', reason } })
          return updated
        })
    }

    if (decision === 'process') {
      return prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'PROCESSING', reviewedAt: request.reviewedAt ?? new Date(), reviewerId: request.reviewerId ?? actorId, processedAt: new Date() }
      })
        .then(async (updated) => {
          await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'PROCESS', fromStatus: request.status, toStatus: 'PROCESSING', reason } })
          return updated
        })
    }

    if (decision === 'success') {
      const updated = await prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'SUCCESS', processedAt: new Date(), reviewerId: request.reviewerId ?? actorId }
      })
      if (request.transactionId) {
        await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: 'SUCCESS' } })
      }
      await prismaTx.wallet.update({
        where: { userId: request.userId },
        data: { frozenCny: { decrement: request.amount }, cashCny: { decrement: request.amount } }
      })
      await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'SUCCESS', fromStatus: request.status, toStatus: 'SUCCESS', reason } })
      await prismaTx.settlementLedger.create({
        data: {
          userId: request.userId,
          withdrawalId: request.id,
          transactionId: request.transactionId,
          kind: 'WITHDRAW_SUCCESS',
          amount: request.amount,
          direction: 'DEBIT',
          balanceDelta: -Number(request.amount),
          description: `提现成功 ¥${Number(request.amount).toFixed(2)}`,
          metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount?.cardLast4 }
        }
      })
      return updated
    }

    if (decision === 'risk_block') {
      const updated = await prismaTx.withdrawalRequest.update({
        where: { id: request.id },
        data: { status: 'RISK_BLOCKED', riskDecision: 'REVIEW', riskReason: reason ?? '提现触发风险拦截', reviewerId: actorId, reviewedAt: new Date() }
      })
      await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: 'RISK_BLOCK', fromStatus: request.status, toStatus: 'RISK_BLOCKED', reason } })
      return updated
    }

    await prismaTx.wallet.update({
      where: { userId: request.userId },
      data: { frozenCny: { decrement: request.amount } }
    })
    if (request.transactionId) {
      await prismaTx.transaction.update({ where: { id: request.transactionId }, data: { status: decision === 'reject' ? 'CANCELLED' : 'FAILED' } })
    }
    const updated = await prismaTx.withdrawalRequest.update({
      where: { id: request.id },
      data: {
        status: decision === 'reject' ? 'REJECTED' : 'FAILED',
        reviewedAt: new Date(),
        reviewerId: actorId,
        rejectReason: decision === 'reject' ? reason ?? '提现审核拒绝' : null,
        failureReason: decision === 'fail' ? reason ?? '出款失败' : null,
      }
    })
    await prismaTx.withdrawalReviewAction.create({ data: { withdrawalRequestId: request.id, actorId, action: decision === 'reject' ? 'REJECT' : 'FAIL', fromStatus: request.status, toStatus: decision === 'reject' ? 'REJECTED' : 'FAILED', reason } })
    await prismaTx.settlementLedger.create({
      data: {
        userId: request.userId,
        withdrawalId: request.id,
        transactionId: request.transactionId,
        kind: 'WITHDRAW_REVERT',
        amount: request.amount,
        direction: 'CREDIT',
        balanceDelta: Number(request.amount),
        description: decision === 'reject' ? '提现审核驳回，释放冻结金额' : '提现失败，释放冻结金额',
        metadata: { bankAccountId: request.bankAccountId, cardLast4: request.bankAccount?.cardLast4 }
      }
    })
    return updated
  })
}

export function registerAdminRoutes(app: FastifyInstance) {
  app.get('/admin/overview', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const q = z.object({ days: z.coerce.number().int().min(7).max(30).default(7) }).parse(req.query || {})
    const start = daysAgo(q.days - 1)
    const since7d = daysAgo(6)

    const [
      recentUsers,
      recentPosts,
      recentNotes,
      recentOrders,
      recentRevenue,
      totalUsers,
      totalPosts,
      totalNotes,
      activeUsers7d,
      suspendedUsers,
      pendingWithdrawals,
      pendingVerifications,
      pendingBankAccounts,
      totalPlatformFee,
      totalVolume,
      redisState,
      activeSessions,
    ] = await Promise.all([
      app.prisma.user.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.post.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.note.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.serviceOrder.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } }),
      app.prisma.transaction.findMany({ where: { createdAt: { gte: start }, status: 'SUCCESS', kind: { in: ['BUY', 'SELL', 'REFUND', 'TOPUP'] } }, select: { createdAt: true, amount: true } }),
      app.prisma.user.count(),
      app.prisma.post.count({ where: { deletedAt: null } }),
      app.prisma.note.count(),
      app.prisma.user.count({ where: { lastLoginAt: { gte: since7d }, deletedAt: null } }),
      app.prisma.user.count({ where: { deletedAt: { not: null } } }),
      app.prisma.withdrawalRequest.count({ where: { status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING'] } } }),
      app.prisma.userVerification.count({ where: { status: { in: ['PENDING', 'RISK_REVIEW'] } } }),
      app.prisma.bankAccount.count({ where: { status: { in: ['PENDING', 'RISK_HOLD'] } } }),
      app.prisma.settlementLedger.aggregate({ _sum: { amount: true }, where: { kind: 'PLATFORM_FEE' } }),
      app.prisma.transaction.aggregate({ _sum: { amount: true }, where: { kind: { in: ['BUY', 'SELL'] }, status: 'SUCCESS' } }),
      app.redis.ping().catch(() => 'DOWN'),
      app.prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
    ])

    return {
      cards: {
        totalUsers,
        activeUsers7d,
        suspendedUsers,
        totalPosts,
        totalNotes,
        totalOrders: await app.prisma.serviceOrder.count(),
        pendingWithdrawals,
        pendingVerifications,
        pendingBankAccounts,
        platformFeeTotal: Number(totalPlatformFee._sum.amount || 0),
        transactionVolume: Math.abs(Number(totalVolume._sum.amount || 0)),
      },
      series: {
        users: buildDailySeries(recentUsers.map((item: { createdAt: Date }) => item.createdAt), q.days),
        content: buildDailySeries([...recentPosts, ...recentNotes].map((item) => item.createdAt), q.days),
        orders: buildDailySeries(recentOrders.map((item: { createdAt: Date }) => item.createdAt), q.days),
        revenue: sumSeries(recentRevenue, q.days),
      },
      system: {
        redis: redisState === 'PONG' ? 'up' : 'down',
        postgres: 'up',
        activeSessions,
        generatedAt: new Date().toISOString(),
      }
    }
  })

  app.get('/admin/users', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      role: z.enum(['all', 'user', 'creator', 'moderator', 'admin']).default('all'),
      status: z.enum(['all', 'active', 'suspended']).default('all'),
      verificationStatus: z.enum(['all', 'pending', 'verified', 'rejected', 'risk_review']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.UserWhereInput = {}
    if (q.query) {
      where.OR = [
        { username: { contains: q.query, mode: 'insensitive' } },
        { nickname: { contains: q.query, mode: 'insensitive' } },
        { email: { contains: q.query, mode: 'insensitive' } },
        { phone: { contains: q.query, mode: 'insensitive' } },
      ]
    }
    if (q.role !== 'all') where.role = q.role.toUpperCase() as any
    if (q.status === 'active') where.deletedAt = null
    if (q.status === 'suspended') where.deletedAt = { not: null }
    if (q.verificationStatus !== 'all') where.verification = { status: q.verificationStatus.toUpperCase() as any }

    const [total, items] = await Promise.all([
      app.prisma.user.count({ where }),
      app.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          verification: true,
          wallet: true,
          _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } }
        }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializeAdminUser)
    }
  })

  app.get('/admin/users/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }

    const user = await app.prisma.user.findUnique({
      where: { id },
      include: {
        verification: true,
        wallet: true,
        _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } }
      }
    })
    if (!user) throw app.httpErrors.notFound('用户不存在')

    const [recentPosts, recentNotes, recentWithdrawals] = await Promise.all([
      app.prisma.post.findMany({ where: { authorId: id }, orderBy: { updatedAt: 'desc' }, take: 5, include: { author: true, noteSources: true } }),
      app.prisma.note.findMany({ where: { ownerId: id }, orderBy: { updatedAt: 'desc' }, take: 5, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } }),
      app.prisma.withdrawalRequest.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 5, include: { user: true, bankAccount: true } }),
    ])

    return {
      profile: serializeAdminUser(user),
      recentPosts: recentPosts.map(serializePost),
      recentNotes: recentNotes.map(serializeNote),
      recentWithdrawals: recentWithdrawals.map(serializeWithdrawal),
    }
  })

  app.post('/admin/users/:id/status', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['suspend', 'activate']), reason: z.string().max(300).optional() }).parse(req.body)

    if (req.user?.sub === id && body.action === 'suspend') throw app.httpErrors.badRequest('不能冻结当前登录管理员')

    const existing = await app.prisma.user.findUnique({
      where: { id },
      include: { verification: true, wallet: true, _count: { select: { posts: true, notes: true, bankAccounts: true, withdrawalRequests: true } } }
    })
    if (!existing) throw app.httpErrors.notFound('用户不存在')

    const updated = await app.prisma.user.update({
      where: { id },
      data: { deletedAt: body.action === 'suspend' ? new Date() : null }
    })

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'user',
      entityId: id,
      action: body.action === 'suspend' ? 'ADMIN_USER_SUSPEND' : 'ADMIN_USER_ACTIVATE',
      payload: { reason: body.reason || null }
    })

    await notifyUser(
      app,
      id,
      body.action === 'suspend' ? '账号已被后台暂时冻结' : '账号已恢复使用',
      body.action === 'suspend'
        ? body.reason || '由于运营审核或风控处置，你的账号已被后台暂时冻结。'
        : body.reason || '你的账号已恢复使用，如有疑问可联系平台客服。',
      '/profile'
    )

    // 埋点：用户被冻结
    if (body.action === 'suspend') {
      publishTrackEvent({
        eventName: 'moderation.user.suspended',
        category: 'moderation',
        userId: req.user?.sub,
        properties: { targetUserId: id, reason: body.reason || null },
        context: { platform: 'api' },
      }).catch(() => undefined)
    }

    return {
      item: serializeAdminUser({
        ...existing,
        ...updated,
      })
    }
  })

  app.get('/admin/content/posts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      status: z.enum(['all', 'published', 'removed', 'hidden']).default('all'),
      type: z.enum(['all', 'article', 'video', 'question', 'announcement']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.PostWhereInput = {}
    if (q.query) {
      where.OR = [
        { title: { contains: q.query, mode: 'insensitive' } },
        { excerpt: { contains: q.query, mode: 'insensitive' } },
        { author: { username: { contains: q.query, mode: 'insensitive' } } },
        { author: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }
    if (q.status === 'published') {
      where.deletedAt = null
      where.visibility = { not: 'PRIVATE' }
    }
    if (q.status === 'removed') where.deletedAt = { not: null }
    if (q.status === 'hidden') {
      where.deletedAt = null
      where.visibility = 'PRIVATE'
    }
    if (q.type !== 'all') {
      where.type = q.type.toUpperCase() as any
    } else {
      // 默认排除公告类型：公告由管理员独立管理，不应出现在内容审核列表
      where.type = { not: 'ANNOUNCEMENT' as any }
    }

    const [total, items] = await Promise.all([
      app.prisma.post.count({ where }),
      app.prisma.post.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true, noteSources: true }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializePost)
    }
  })

  /**
   * Admin 预览 - 返回帖子的完整正文 (contentMarkdown / contentHtml / cover / tags),
   * 让管理后台可以用与前台一致的 Markdown 渲染管线预览，实现"预览=发布"。
   */
  app.get('/admin/content/posts/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const post = await app.prisma.post.findUnique({
      where: { id },
      include: { author: true, noteSources: true }
    })
    if (!post) throw app.httpErrors.notFound('内容不存在')
    return { item: serializePostDetail(post) }
  })

  app.post('/admin/content/posts/:id/review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({
      action: z.enum(['approve', 'takedown', 'restore', 'feature', 'unfeature', 'hide', 'publish', 'suggest', 'reject']),
      reason: z.string().max(500).optional()
    }).parse(req.body)

    const post = await app.prisma.post.findUnique({ where: { id }, include: { author: true, noteSources: true } })
    if (!post) throw app.httpErrors.notFound('内容不存在')

    const data: Prisma.PostUpdateInput = {}
    if (body.action === 'approve' || body.action === 'restore' || body.action === 'publish') {
      data.deletedAt = null
      data.reviewStatus = 'approved'
      data.reviewNote = null
      if (body.action !== 'restore') {
        data.visibility = 'PUBLIC'
        data.publishedAt = post.publishedAt || new Date()
      }
    }
    if (body.action === 'suggest') {
      // 建议：内容退回草稿状态，用户可选择直接发布或修改后重新提交
      data.deletedAt = null
      data.visibility = 'PRIVATE'
      data.reviewStatus = 'suggested'
      data.reviewNote = body.reason || null
    }
    if (body.action === 'reject' || body.action === 'takedown') {
      data.deletedAt = new Date()
      data.reviewStatus = 'rejected'
      data.reviewNote = body.reason || null
    }
    if (body.action === 'hide') {
      data.deletedAt = null
      data.visibility = 'PRIVATE'
      data.reviewStatus = 'rejected'
    }
    if (body.action === 'feature') data.featured = true
    if (body.action === 'unfeature') data.featured = false

    const updated = await app.prisma.post.update({ where: { id }, data, include: { author: true, noteSources: true } })

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'post',
      entityId: id,
      action: `ADMIN_POST_${body.action.toUpperCase()}`,
      payload: { reason: body.reason || null }
    })

    // 公告类型帖子由管理员直接管理，不向作者发送审核通知
    if (post.type !== 'ANNOUNCEMENT') {
      const postNotifyTitle =
        body.action === 'approve' || body.action === 'publish' ? `恭喜！你的内容《${post.title}》已通过审核`
        : body.action === 'suggest' ? `你的内容《${post.title}》有审核建议`
        : body.action === 'reject' || body.action === 'takedown' || body.action === 'hide' ? `你的内容《${post.title}》未通过审核`
        : body.action === 'restore' ? `你的内容《${post.title}》已恢复发布`
        : body.action === 'feature' ? `你的内容《${post.title}》已被推荐`
        : `你的内容《${post.title}》状态已更新`
      const postNotifyBody =
        body.action === 'approve' || body.action === 'publish'
          ? `你提交的内容《${post.title}》已通过平台审核，现已在社区公开展示。感谢你的优质创作！`
        : body.action === 'suggest'
          ? `你提交的内容《${post.title}》有审核建议：${body.reason || '请查看详情'}。你可以选择直接发布或根据建议修改后重新提交审核。`
        : body.action === 'reject' || body.action === 'takedown' || body.action === 'hide'
          ? `很遗憾，你提交的内容《${post.title}》未通过平台审核。${body.reason ? `打回原因：${body.reason}` : '如有疑问请联系管理员。'}${body.reason ? ' 请根据以上原因修改后重新提交。' : ''}`
        : body.action === 'restore'
          ? `你的内容《${post.title}》已被恢复发布，现已在社区公开展示。`
        : body.action === 'feature'
          ? `你的内容《${post.title}》因质量优秀已被编辑推荐，将获得更多曝光。继续加油！`
        : body.reason || `后台已对你的内容执行 ${body.action} 处理。`
      await notifyUser(
        app,
        post.authorId,
        postNotifyTitle,
        postNotifyBody,
        `/post/${post.id}`,
        { action: body.action, sourceType: 'post', reason: body.reason || null }
      )
    }

    return { item: serializePost(updated) }
  })

  app.get('/admin/content/notes', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      query: z.string().trim().optional(),
      status: z.enum(['all', 'published', 'private', 'pinned']).default('all'),
    }).parse(req.query || {})

    const where: Prisma.NoteWhereInput = {}
    if (q.query) {
      where.OR = [
        { title: { contains: q.query, mode: 'insensitive' } },
        { contentMarkdown: { contains: q.query, mode: 'insensitive' } },
        { owner: { username: { contains: q.query, mode: 'insensitive' } } },
        { owner: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }
    if (q.status === 'published') where.isPublic = true
    if (q.status === 'private') where.isPublic = false
    if (q.status === 'pinned') where.pinned = true

    const [total, items] = await Promise.all([
      app.prisma.note.count({ where }),
      app.prisma.note.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } }
      })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializeNote)
    }
  })

  /**
   * Admin 预览 - 返回笔记的完整正文，让管理后台可以用与前台一致的管线渲染。
   */
  app.get('/admin/content/notes/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const note = await app.prisma.note.findUnique({
      where: { id },
      include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } }
    })
    if (!note) throw app.httpErrors.notFound('笔记不存在')
    return { item: serializeNoteDetail(note) }
  })

  app.post('/admin/content/notes/:id/review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['approve', 'make_public', 'make_private', 'pin', 'unpin']), reason: z.string().max(300).optional() }).parse(req.body)

    const note = await app.prisma.note.findUnique({ where: { id }, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } })
    if (!note) throw app.httpErrors.notFound('笔记不存在')

    const data: Prisma.NoteUpdateInput = {}
    if (body.action === 'approve' || body.action === 'make_public') data.isPublic = true
    if (body.action === 'make_private') data.isPublic = false
    if (body.action === 'pin') data.pinned = true
    if (body.action === 'unpin') data.pinned = false

    const updated = await app.prisma.note.update({ where: { id }, data, include: { owner: true, publishLinks: { orderBy: { createdAt: 'desc' }, take: 3 } } })

    await Promise.all([
      createAuditLog(app, {
        actorId: req.user!.sub,
        entityType: 'note',
        entityId: id,
        action: `admin.content.note.${body.action}`,
        payload: { reason: body.reason }
      }),
      updated.ownerId
        ? notifyUser(app, updated.ownerId, '笔记可见性已调整', body.reason || `平台已对你的笔记执行 ${body.action} 操作。`, `/notes/${id}`)
        : Promise.resolve(),
    ])

    return { item: serializeNote(updated) }
  })

  app.get('/admin/content/resources', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(24),
      query: z.string().trim().optional(),
      type: z.enum(['all', 'model', 'dataset', 'tool', 'skill', 'mcp', 'video', 'service']).default('all'),
      status: z.enum(['all', 'published', 'draft', 'pending', 'active', 'paused', 'rejected']).default('all'),
    }).parse(req.query || {})

    const tasks: Array<Promise<{ total: number; items: any[] }>> = []
    const shouldLoad = (type: string) => q.type === 'all' || q.type === type

    if (shouldLoad('model')) {
      const where: Prisma.ModelWhereInput = q.query ? { OR: [{ name: { contains: q.query, mode: 'insensitive' } }, { displayName: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }] } : {}
      tasks.push(Promise.all([
        app.prisma.model.count({ where }),
        app.prisma.model.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'model', items, (item, moderation) => serializeResource(item, 'model', moderation)) })))
    }
    if (shouldLoad('dataset')) {
      const where: Prisma.DatasetWhereInput = q.query ? { OR: [{ name: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }] } : {}
      tasks.push(Promise.all([
        app.prisma.dataset.count({ where }),
        app.prisma.dataset.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'dataset', items, (item, moderation) => serializeResource(item, 'dataset', moderation)) })))
    }
    if (shouldLoad('tool')) {
      const where: Prisma.ToolWhereInput = q.query ? { OR: [{ name: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }, { tagline: { contains: q.query, mode: 'insensitive' } }] } : {}
      tasks.push(Promise.all([
        app.prisma.tool.count({ where }),
        app.prisma.tool.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'tool', items, (item, moderation) => serializeResource(item, 'tool', moderation)) })))
    }
    if (shouldLoad('skill')) {
      const where: Prisma.SkillWhereInput = q.query ? { OR: [{ name: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }] } : {}
      tasks.push(Promise.all([
        app.prisma.skill.count({ where }),
        app.prisma.skill.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'skill', items, (item, moderation) => serializeResource(item, 'skill', moderation)) })))
    }
    if (shouldLoad('mcp')) {
      const where: Prisma.McpServerWhereInput = q.query ? { OR: [{ name: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }] } : {}
      tasks.push(Promise.all([
        app.prisma.mcpServer.count({ where }),
        app.prisma.mcpServer.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'mcp', items, (item, moderation) => serializeResource(item, 'mcp', moderation)) })))
    }
    if (shouldLoad('video')) {
      const where: Prisma.VideoWhereInput = {}
      if (q.query) where.OR = [{ title: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }]
      if (q.status === 'draft') where.publishedAt = null
      tasks.push(Promise.all([
        app.prisma.video.count({ where }),
        app.prisma.video.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'video', items, (item, moderation) => serializeResource(item, 'video', moderation)) })))
    }
    if (shouldLoad('service')) {
      const where: Prisma.ServiceWhereInput = {}
      if (q.query) where.OR = [{ title: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }]
      if (q.status !== 'all' && ['pending', 'active', 'paused', 'rejected'].includes(q.status)) where.status = q.status.toUpperCase() as any
      tasks.push(Promise.all([
        app.prisma.service.count({ where }),
        app.prisma.service.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(([total, items]) => ({ total, items: items.map((item) => serializeResource(item, 'service')) })))
    }
    if (shouldLoad('idea')) {
      const where: any = {}
      if (q.query) where.OR = [{ name: { contains: q.query, mode: 'insensitive' } }, { description: { contains: q.query, mode: 'insensitive' } }]
      tasks.push(Promise.all([
        app.prisma.idea.count({ where }),
        app.prisma.idea.findMany({ where, include: { author: true }, take: q.pageSize, orderBy: { createdAt: 'desc' } }),
      ]).then(async ([total, items]) => ({ total, items: await resourceListBucket(app, 'idea', items, (item, moderation) => serializeResource(item, 'idea', moderation)) })))
    }

    const buckets = await Promise.all(tasks)
    const merged = buckets.flatMap((bucket) => bucket.items)
      .filter((item) => matchesResourceStatus(item.status, q.status))
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    const total = merged.length
    const start = (q.page - 1) * q.pageSize
    const items = merged.slice(start, start + q.pageSize)
    return { total, page: q.page, pageSize: q.pageSize, hasMore: start + q.pageSize < total, items }
  })

  app.post('/admin/content/resources/:type/:id/review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { type, id } = req.params as { type: string; id: string }
    const body = z.object({
      action: z.enum(['approve', 'reject', 'pause', 'publish', 'suggest']),
      reason: z.string().max(500).optional()
    }).parse(req.body)
    const actorId = req.user!.sub

    if (type === 'service') {
      const record = await app.prisma.service.findUnique({ where: { id }, include: { author: true } })
      if (!record) throw app.httpErrors.notFound('服务不存在')
      // suggest 状态：退回草稿（DRAFT）
      const nextStatus = body.action === 'approve' || body.action === 'publish' ? 'ACTIVE'
        : body.action === 'pause' ? 'PAUSED'
        : body.action === 'suggest' ? 'DRAFT'
        : 'REJECTED'
      // GET /services 同时按 status='ACTIVE' AND reviewStatus='approved' 过滤；
      // 必须同步更新 reviewStatus，否则审核通过的服务不会出现在公开列表。
      const nextReviewStatus = body.action === 'approve' || body.action === 'publish' ? 'approved'
        : body.action === 'suggest' ? 'suggested'
        : body.action === 'reject' ? 'rejected'
        : record.reviewStatus
      const updated = await app.prisma.service.update({
        where: { id },
        data: {
          status: nextStatus as any,
          reviewStatus: nextReviewStatus,
          reviewNote: body.reason ?? (body.action === 'approve' || body.action === 'publish' ? null : record.reviewNote),
        },
        include: { author: true },
      })
      await Promise.all([
        createAuditLog(app, { actorId, entityType: 'service', entityId: id, action: `admin.content.resource.${body.action}`, payload: { reason: body.reason, type } }),
        (() => {
          const svcName = record.title || '未命名服务'
          const svcTitle =
            body.action === 'approve' || body.action === 'publish' ? `恭喜！你的服务《${svcName}》已通过审核`
            : body.action === 'suggest' ? `你的服务《${svcName}》有审核建议`
            : body.action === 'reject' ? `你的服务《${svcName}》未通过审核`
            : `你的服务《${svcName}》状态已更新`
          const svcBody =
            body.action === 'approve' || body.action === 'publish'
              ? `你提交的服务《${svcName}》已通过平台审核，现已在社区公开展示。感谢你的优质贡献！`
            : body.action === 'suggest'
              ? `你提交的服务《${svcName}》有审核建议：${body.reason || '请查看详情'}。你可以选择直接发布或根据建议修改后重新提交审核。`
            : body.action === 'reject'
              ? `很遗憾，你提交的服务《${svcName}》未通过平台审核。${body.reason ? `打回原因：${body.reason} 请根据以上原因修改后重新提交。` : '如有疑问请联系管理员。'}`
            : body.reason || `平台已对你的服务执行 ${body.action} 操作。`
          return notifyUser(app, record.authorId, svcTitle, svcBody, `/plaza/services/${id}`, { action: body.action, sourceType: 'service', reason: body.reason || null })
        })(),
      ])
      return { item: serializeResource(updated, 'service') }
    }

    const record = await loadModeratableResource(app, type, id)
    if (!record) throw app.httpErrors.notFound('资源不存在')

    const visibility = normalizeResourceProjectionVisibility(body.action)
    const status = normalizeResourceReviewStatus(body.action)
    const resourceRecord = record as Record<string, any>
    const title = resourceRecord.displayName || resourceRecord.title || resourceRecord.name || '未命名资源'
    const subtitle = resourceRecord.description || resourceRecord.tagline || ''
    // Tool 的公开列表以 Tool.status 为真源（参见 GET /tools），必须在审核时同步状态；
    // 否则审核通过的工具不会出现在资源广场。
    const updated = type === 'video'
      ? await updateModeratableVideo(app, id, visibility === 'PUBLIC')
      : type === 'tool'
        ? await app.prisma.tool.update({ where: { id }, data: { status }, include: { author: true } })
        : record

    await Promise.all([
      upsertResourceProjection(app, {
        sourceType: type,
        sourceId: id,
        ownerId: resourceRecord.authorId || null,
        title,
        excerpt: subtitle,
        tags: Array.isArray(resourceRecord.tags) ? resourceRecord.tags.map((tag: unknown) => String(tag)) : [],
        visibility,
        moderationAction: body.action,
        reason: body.reason,
      }),
      createAuditLog(app, { actorId, entityType: type, entityId: id, action: `admin.content.resource.${body.action}`, payload: { reason: body.reason, type } }),
      resourceRecord.authorId
        ? (() => {
            const resNotifyTitle =
              body.action === 'approve' || body.action === 'publish' ? `恭喜！你的${title}已通过审核`
              : body.action === 'suggest' ? `你的${title}有审核建议`
              : body.action === 'reject' ? `你的${title}未通过审核`
              : body.action === 'pause' ? `你的${title}已被暂停展示`
              : `你的${title}状态已更新`
            const resNotifyBody =
              body.action === 'approve' || body.action === 'publish'
                ? `你提交的${title}已通过平台审核，现已在社区公开展示。感谢你的优质贡献！`
              : body.action === 'suggest'
                ? `你提交的${title}有审核建议：${body.reason || '请查看详情'}。你可以选择直接发布或根据建议修改后重新提交审核。`
              : body.action === 'reject'
                ? `很遗憾，你提交的${title}未通过平台审核。${body.reason ? `打回原因：${body.reason} 请根据以上原因修改后重新提交。` : '如有疑问请联系管理员。'}`
              : body.action === 'pause'
                ? `你的${title}已被平台暂停展示。${body.reason ? `原因：${body.reason}` : '如有疑问请联系管理员。'}`
              : body.reason || `平台已对你的${title}执行 ${body.action} 操作。`
            return notifyUser(app, resourceRecord.authorId, resNotifyTitle, resNotifyBody, buildResourcePath(type, updated), { action: body.action, sourceType: type, reason: body.reason || null })
          })()
        : Promise.resolve(),
    ])

    return { item: serializeResource(updated, type, { status }) }
  })

  app.get('/admin/reports', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'in_review', 'action_taken', 'rejected']).default('all'),
      targetType: z.enum(['all', 'post', 'model', 'dataset', 'tool', 'skill', 'mcp', 'video', 'service', 'idea']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.AbuseReportWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.targetType !== 'all') where.targetType = q.targetType.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { reason: { contains: q.query, mode: 'insensitive' } },
        { detail: { contains: q.query, mode: 'insensitive' } },
        { targetId: { contains: q.query, mode: 'insensitive' } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.abuseReport.count({ where }),
      app.prisma.abuseReport.findMany({
        where,
        include: { reporter: true, reviewer: true },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])

    const targets = await Promise.all(items.map(async (item) => {
      if (item.targetType === 'POST') {
        const post = await app.prisma.post.findUnique({ where: { id: item.targetId }, include: { author: true } })
        return serializeAbuseReport({ ...item, target: post ? { id: post.id, title: post.title, sourceType: 'post', author: post.author ? publicUser(post.author) : null } : null })
      }
      if (item.targetType === 'SERVICE') {
        const service = await app.prisma.service.findUnique({ where: { id: item.targetId }, include: { author: true } })
        return serializeAbuseReport({ ...item, target: service ? { id: service.id, title: service.title, sourceType: 'service', author: service.author ? publicUser(service.author) : null, status: String(service.status || '').toLowerCase() } : null })
      }
      const projection = await app.prisma.searchProjection.findUnique({ where: { sourceType_sourceId: { sourceType: item.targetType.toLowerCase(), sourceId: item.targetId } } }).catch(() => null)
      return serializeAbuseReport({ ...item, target: projection ? { id: item.targetId, title: projection.title, sourceType: projection.sourceType, excerpt: projection.excerpt } : null })
    }))

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: targets }
  })

  app.post('/admin/reports/:id/resolve', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ action: z.enum(['accept', 'dismiss', 'reviewing']), reason: z.string().max(300).optional() }).parse(req.body)
    const record = await app.prisma.abuseReport.findUnique({ where: { id }, include: { reporter: true } })
    if (!record) throw app.httpErrors.notFound('举报不存在')

    const nextStatus = body.action === 'accept' ? 'ACTION_TAKEN' : body.action === 'dismiss' ? 'REJECTED' : 'IN_REVIEW'
    const updated = await app.prisma.abuseReport.update({
      where: { id },
      data: {
        status: nextStatus as any,
        reviewerId: req.user!.sub,
        resolutionNote: body.reason,
        handledAt: body.action === 'reviewing' ? null : new Date(),
      },
      include: { reporter: true, reviewer: true },
    })

    if (body.action === 'accept' && record.targetType === 'POST') {
      await app.prisma.post.update({ where: { id: record.targetId }, data: { deletedAt: new Date(), visibility: 'PRIVATE' } }).catch(() => null)
    }
    if (body.action === 'accept' && record.targetType === 'SERVICE') {
      await app.prisma.service.update({ where: { id: record.targetId }, data: { status: 'PAUSED' } }).catch(() => null)
    }
    if (body.action === 'accept' && record.targetType === 'IDEA') {
      await app.prisma.idea.update({ where: { id: record.targetId }, data: { status: 'PAUSED' } }).catch(() => null)
    }

    await Promise.all([
      createAuditLog(app, { actorId: req.user!.sub, entityType: 'abuse-report', entityId: id, action: `admin.report.${body.action}`, payload: { reason: body.reason, targetType: record.targetType, targetId: record.targetId } }),
      notifyUser(app, record.reporterId, '举报处理进度已更新', body.reason || `你提交的举报已进入 ${nextStatus.toLowerCase()} 状态。`, undefined, { reportId: id, status: nextStatus.toLowerCase() }),
    ])

    return { item: serializeAbuseReport(updated) }
  })

  /**
   * 批量查询若干内容是否存在“活跃举报”（PENDING / IN_REVIEW），用于内容管理列表的“被举报置顶”能力。
   * 入参：targets = [{ targetType: 'post' | 'video' | 'model' | ..., targetId: string }, ...]
   * 出参：reports = { '[type]:[id]': { count, latestReportId, latestReason, status, reporters: [...] } }
   */
  app.post('/admin/reports/lookup', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      targets: z.array(z.object({
        targetType: z.enum(['post', 'video', 'model', 'dataset', 'tool', 'skill', 'mcp', 'service', 'idea']),
        targetId: z.string().min(1),
      })).min(1).max(200),
      includeResolved: z.boolean().optional().default(false),
    }).parse(req.body || {})

    const statusFilter: any = body.includeResolved ? undefined : { in: ['PENDING', 'IN_REVIEW'] }

    const records = await app.prisma.abuseReport.findMany({
      where: {
        OR: body.targets.map((t) => ({ targetType: t.targetType.toUpperCase() as any, targetId: t.targetId })),
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: { reporter: true },
      orderBy: { createdAt: 'desc' },
    })

    const summary: Record<string, {
      key: string
      targetType: string
      targetId: string
      count: number
      latestReportId: string
      latestReason: string
      latestStatus: string
      latestCreatedAt: Date
      reporters: Array<{ id: string; nickname: string | null; username: string | null }>
      reportIds: string[]
    }> = {}

    for (const r of records) {
      const tt = String(r.targetType).toLowerCase()
      const key = `${tt}:${r.targetId}`
      if (!summary[key]) {
        summary[key] = {
          key,
          targetType: tt,
          targetId: r.targetId,
          count: 0,
          latestReportId: r.id,
          latestReason: r.reason || '',
          latestStatus: String(r.status).toLowerCase(),
          latestCreatedAt: r.createdAt,
          reporters: [],
          reportIds: [],
        }
      }
      const slot = summary[key]
      slot.count += 1
      slot.reportIds.push(r.id)
      if (r.reporter) {
        slot.reporters.push({ id: r.reporter.id, nickname: r.reporter.nickname, username: r.reporter.username })
      }
    }

    return { reports: summary }
  })

  /**
   * 统一“下架并通知”入口：用于内容管理列表中的“处理举报 → 下架”动作。
   * - 根据 sourceType 调用对应模型的下架/暂停操作（POST: deletedAt, SERVICE: PAUSED, 其他资源: searchProjection PRIVATE，VIDEO 取消发布）
   * - 写审计日志
   * - 通知作者；若提供了 reportIds 则将相关举报标记为 ACTION_TAKEN 并通知所有举报者
   */
  app.post('/admin/content/takedown', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      sourceType: z.enum(['post', 'video', 'model', 'dataset', 'tool', 'skill', 'mcp', 'service', 'idea']),
      sourceId: z.string().min(1),
      reason: z.string().trim().min(1, '请填写下架原因').max(500),
      reportIds: z.array(z.string()).optional().default([]),
      replyToReporters: z.string().trim().max(500).optional(),
    }).parse(req.body)

    const actorId = req.user!.sub
    const sourceType = body.sourceType
    const sourceId = body.sourceId

    // 1) 找到内容并执行下架
    let title = '该内容'
    let authorId: string | null = null
    let refUrl: string | undefined

    if (sourceType === 'post') {
      const post = await app.prisma.post.findUnique({ where: { id: sourceId }, include: { author: true } })
      if (!post) throw app.httpErrors.notFound('内容不存在')
      title = post.title
      authorId = post.authorId
      refUrl = `/post/${post.id}`
      await app.prisma.post.update({
        where: { id: sourceId },
        data: {
          deletedAt: new Date(),
          visibility: 'PRIVATE',
          reviewStatus: 'rejected',
          reviewNote: body.reason,
        },
      })
    } else if (sourceType === 'service') {
      const svc = await app.prisma.service.findUnique({ where: { id: sourceId }, include: { author: true } })
      if (!svc) throw app.httpErrors.notFound('服务不存在')
      title = svc.title
      authorId = svc.authorId
      refUrl = `/plaza/services/${svc.id}`
      await app.prisma.service.update({ where: { id: sourceId }, data: { status: 'PAUSED' } })
    } else {
      const record: any = await loadModeratableResource(app, sourceType, sourceId)
      if (!record) throw app.httpErrors.notFound('内容不存在')
      title = record.displayName || record.title || record.name || '该内容'
      authorId = record.authorId || null
      refUrl = buildResourcePath(sourceType, record)
      if (sourceType === 'video') {
        await updateModeratableVideo(app, sourceId, false)
      }
      await upsertResourceProjection(app, {
        sourceType,
        sourceId,
        ownerId: authorId,
        title,
        excerpt: record.description || record.tagline || record.excerpt || null,
        tags: Array.isArray(record.tags) ? record.tags.map((t: unknown) => String(t)) : [],
        visibility: 'PRIVATE',
        moderationAction: 'reject',
        reason: body.reason,
      })
    }

    // 2) 标记相关举报为已处理
    let resolvedReports: Array<{ id: string; reporterId: string }> = []
    if (body.reportIds.length) {
      const reports = await app.prisma.abuseReport.findMany({
        where: { id: { in: body.reportIds }, targetType: sourceType.toUpperCase() as any, targetId: sourceId },
      })
      resolvedReports = reports.map((r) => ({ id: r.id, reporterId: r.reporterId }))
      if (reports.length) {
        await app.prisma.abuseReport.updateMany({
          where: { id: { in: reports.map((r) => r.id) } },
          data: { status: 'ACTION_TAKEN', reviewerId: actorId, resolutionNote: body.reason, handledAt: new Date() },
        })
      }
    } else {
      // 即使未显式传入 reportIds，也把当前活跃举报一并处理掉，避免遗留
      const reports = await app.prisma.abuseReport.findMany({
        where: {
          targetType: sourceType.toUpperCase() as any,
          targetId: sourceId,
          status: { in: ['PENDING', 'IN_REVIEW'] },
        },
      })
      resolvedReports = reports.map((r) => ({ id: r.id, reporterId: r.reporterId }))
      if (reports.length) {
        await app.prisma.abuseReport.updateMany({
          where: { id: { in: reports.map((r) => r.id) } },
          data: { status: 'ACTION_TAKEN', reviewerId: actorId, resolutionNote: body.reason, handledAt: new Date() },
        })
      }
    }

    // 3) 通知作者
    const notifyTasks: Array<Promise<unknown>> = []
    if (authorId) {
      notifyTasks.push(notifyUser(
        app,
        authorId,
        `你的内容《${title}》已被下架`,
        `经平台管理员审核，你的${sourceType === 'post' ? '帖子' : sourceType === 'video' ? '视频' : sourceType === 'service' ? '服务' : sourceType === 'idea' ? 'Idea' : '资源'}《${title}》已被下架。下架原因：${body.reason}。如有疑问，请联系平台客服。`,
        refUrl,
        { action: 'takedown', sourceType, sourceId, reason: body.reason },
      ))
    }

    // 4) 通知所有举报者（去重）
    const uniqueReporterIds = Array.from(new Set(resolvedReports.map((r) => r.reporterId).filter((id) => id && id !== authorId)))
    for (const reporterId of uniqueReporterIds) {
      notifyTasks.push(notifyUser(
        app,
        reporterId,
        `你举报的内容《${title}》已被处理`,
        `感谢你的举报。经平台审核，你举报的内容已被下架处理。${body.replyToReporters ? `管理员回复：${body.replyToReporters}` : `处理结论：${body.reason}`}`,
        refUrl,
        { action: 'takedown', sourceType, sourceId, reason: body.reason, reply: body.replyToReporters || null },
      ))
    }

    notifyTasks.push(createAuditLog(app, {
      actorId,
      entityType: sourceType,
      entityId: sourceId,
      action: 'admin.content.takedown',
      payload: { reason: body.reason, reportIds: resolvedReports.map((r) => r.id), notifiedReporters: uniqueReporterIds.length },
    }))

    await Promise.all(notifyTasks)

    // 实时同步：广播下架事件，通知社区前端刷新
    void publishGlobalRealtimeEvent({
      type: 'content.reviewed',
      contentType: sourceType,
      contentId: sourceId,
      action: 'takedown',
      title,
      ts: Date.now(),
    })

    return {
      ok: true,
      sourceType,
      sourceId,
      resolvedReports: resolvedReports.length,
      notifiedReporters: uniqueReporterIds.length,
      notifiedAuthor: authorId ? 1 : 0,
    }
  })

  /**
   * 仅向举报者发送一条“站内通知回复”，不下架内容（用于举报核查后的告知）。
   * 不传 reportIds 时会自动取该内容下的所有活跃举报。
   */
  app.post('/admin/content/reply-reporters', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      sourceType: z.enum(['post', 'video', 'model', 'dataset', 'tool', 'skill', 'mcp', 'service', 'idea']),
      sourceId: z.string().min(1),
      message: z.string().trim().min(1, '回复内容不能为空').max(800),
      reportIds: z.array(z.string()).optional().default([]),
      // 默认 dismiss：「认为举报不成立 / 仅回复举报者」后，活跃举报会被置为 REJECTED，内容在前端不再被标记为“被举报”。
      markStatus: z.enum(['reviewing', 'dismiss', 'keep']).optional().default('dismiss'),
    }).parse(req.body)

    const actorId = req.user!.sub

    let reports = body.reportIds.length
      ? await app.prisma.abuseReport.findMany({ where: { id: { in: body.reportIds } } })
      : await app.prisma.abuseReport.findMany({
          where: {
            targetType: body.sourceType.toUpperCase() as any,
            targetId: body.sourceId,
            status: { in: ['PENDING', 'IN_REVIEW'] },
          },
        })

    if (!reports.length) return { ok: true, notified: 0 }

    if (body.markStatus !== 'keep') {
      const nextStatus = body.markStatus === 'dismiss' ? 'REJECTED' : 'IN_REVIEW'
      await app.prisma.abuseReport.updateMany({
        where: { id: { in: reports.map((r) => r.id) } },
        data: { status: nextStatus as any, reviewerId: actorId, resolutionNote: body.message, handledAt: nextStatus === 'IN_REVIEW' ? null : new Date() },
      })
    }

    const uniqueReporterIds = Array.from(new Set(reports.map((r) => r.reporterId).filter(Boolean)))
    await Promise.all(uniqueReporterIds.map((reporterId) =>
      notifyUser(
        app,
        reporterId,
        '关于你提交的举报',
        body.message,
        undefined,
        { sourceType: body.sourceType, sourceId: body.sourceId, action: 'reply', markStatus: body.markStatus },
      ),
    ))

    await createAuditLog(app, {
      actorId,
      entityType: body.sourceType,
      entityId: body.sourceId,
      action: 'admin.report.reply',
      payload: { message: body.message, reportIds: reports.map((r) => r.id), markStatus: body.markStatus },
    })

    return { ok: true, notified: uniqueReporterIds.length, reports: reports.length }
  })

  /**
   * 「恢复上架」统一入口：将被下架的内容重新设为已发布状态。
   * - Post: deletedAt=null, visibility=PUBLIC, reviewStatus=approved
   * - Service: status=ACTIVE
   * - 其他资源: 重写 searchProjection 为 PUBLIC + moderationAction=approve
   * - Video: 重新 publishedAt = now()
   * - 通知作者，写入审计日志
   */
  app.post('/admin/content/restore', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      sourceType: z.enum(['post', 'video', 'model', 'dataset', 'tool', 'skill', 'mcp', 'service', 'idea']),
      sourceId: z.string().min(1),
      note: z.string().trim().max(500).optional(),
    }).parse(req.body)

    const actorId = req.user!.sub
    const sourceType = body.sourceType
    const sourceId = body.sourceId

    let title = '该内容'
    let authorId: string | null = null
    let refUrl: string | undefined

    if (sourceType === 'post') {
      const post = await app.prisma.post.findUnique({ where: { id: sourceId } })
      if (!post) throw app.httpErrors.notFound('内容不存在')
      title = post.title
      authorId = post.authorId
      refUrl = `/post/${post.id}`
      await app.prisma.post.update({
        where: { id: sourceId },
        data: {
          deletedAt: null,
          visibility: 'PUBLIC',
          reviewStatus: 'approved',
          reviewNote: body.note || null,
        },
      })
    } else if (sourceType === 'service') {
      const svc = await app.prisma.service.findUnique({ where: { id: sourceId } })
      if (!svc) throw app.httpErrors.notFound('服务不存在')
      title = svc.title
      authorId = svc.authorId
      refUrl = `/plaza/services/${svc.id}`
      await app.prisma.service.update({ where: { id: sourceId }, data: { status: 'ACTIVE' } })
    } else {
      const record: any = await loadModeratableResource(app, sourceType, sourceId)
      if (!record) throw app.httpErrors.notFound('内容不存在')
      title = record.displayName || record.title || record.name || '该内容'
      authorId = record.authorId || null
      refUrl = buildResourcePath(sourceType, record)
      if (sourceType === 'video') {
        await updateModeratableVideo(app, sourceId, true)
      }
      await upsertResourceProjection(app, {
        sourceType,
        sourceId,
        ownerId: authorId,
        title,
        excerpt: record.description || record.tagline || record.excerpt || null,
        tags: Array.isArray(record.tags) ? record.tags.map((t: unknown) => String(t)) : [],
        visibility: 'PUBLIC',
        moderationAction: 'approve',
        reason: body.note || undefined,
      })
    }

    if (authorId) {
      await notifyUser(
        app,
        authorId,
        `你的内容《${title}》已重新上架`,
        `你的${sourceType === 'post' ? '帖子' : sourceType === 'video' ? '视频' : sourceType === 'service' ? '服务' : sourceType === 'idea' ? 'Idea' : '资源'}《${title}》已被管理员恢复上架。${body.note ? `备注：${body.note}。` : ''}`,
        refUrl,
        { action: 'restore', sourceType, sourceId, note: body.note || null },
      )
    }

    await createAuditLog(app, {
      actorId,
      entityType: sourceType,
      entityId: sourceId,
      action: 'admin.content.restore',
      payload: { note: body.note || null },
    })

    // 实时同步：广播恢复上架事件，通知社区前端刷新
    void publishGlobalRealtimeEvent({
      type: 'content.reviewed',
      contentType: sourceType,
      contentId: sourceId,
      action: 'restore',
      title,
      ts: Date.now(),
    })

    return { ok: true, sourceType, sourceId, notifiedAuthor: authorId ? 1 : 0 }
  })

  app.get('/admin/finance/verifications', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'verified', 'rejected', 'risk_review']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.UserVerificationWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { realName: { contains: q.query, mode: 'insensitive' } },
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.userVerification.count({ where }),
      app.prisma.userVerification.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true } })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeVerification) }
  })

  app.get('/admin/finance/bank-accounts', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'active', 'rejected', 'disabled', 'risk_hold']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.BankAccountWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { bankName: { contains: q.query, mode: 'insensitive' } },
        { cardHolderName: { contains: q.query, mode: 'insensitive' } },
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.bankAccount.count({ where }),
      app.prisma.bankAccount.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true } })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeBankAccount) }
  })

  app.get('/admin/finance/withdrawals', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'under_review', 'approved', 'processing', 'success', 'rejected', 'failed', 'cancelled', 'risk_blocked']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.WithdrawalRequestWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { user: { username: { contains: q.query, mode: 'insensitive' } } },
        { user: { nickname: { contains: q.query, mode: 'insensitive' } } },
        { bankAccount: { bankName: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items, amount] = await Promise.all([
      app.prisma.withdrawalRequest.count({ where }),
      app.prisma.withdrawalRequest.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: true, bankAccount: true } }),
      app.prisma.withdrawalRequest.aggregate({ _sum: { amount: true }, where }),
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      totalAmount: Number(amount._sum.amount || 0),
      items: items.map(serializeWithdrawal)
    }
  })

  app.post('/admin/finance/withdrawals/batch-review', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      ids: z.array(z.string().min(1)).min(1).max(100),
      decision: z.enum(['approve', 'reject', 'process', 'success', 'fail', 'risk_block']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const requests = await app.prisma.withdrawalRequest.findMany({
      where: { id: { in: body.ids } },
      include: { user: true, bankAccount: true }
    })
    const map = new Map(requests.map((item) => [item.id, item]))

    const updatedItems: any[] = []
    for (const id of body.ids) {
      const request = map.get(id)
      if (!request) continue
      await applyWithdrawalDecision(app, request, req.user!.sub, body.decision, body.reason)
      const fresh = await app.prisma.withdrawalRequest.findUnique({ where: { id }, include: { user: true, bankAccount: true } })
      if (fresh) updatedItems.push(fresh)
      await createAuditLog(app, {
        actorId: req.user?.sub,
        entityType: 'withdrawal',
        entityId: id,
        action: `ADMIN_WITHDRAWAL_${body.decision.toUpperCase()}`,
        payload: { reason: body.reason || null }
      })
    }

    return {
      processed: updatedItems.length,
      decision: body.decision,
      items: updatedItems.map(serializeWithdrawal)
    }
  })

  app.post('/admin/finance/topups/test-credit', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    if (process.env.NODE_ENV === 'production') {
      throw app.httpErrors.forbidden('生产环境不允许使用测试充值入口')
    }

    const body = z.object({
      userId: z.string().min(1).optional(),
      keyword: z.string().trim().min(1).optional(),
      amount: z.coerce.number().positive().max(50000),
      note: z.string().max(300).optional(),
      channel: z.enum(['admin_credit', 'alipay', 'wechat', 'stripe']).default('admin_credit'),
    }).parse(req.body)

    const user = body.userId
      ? await app.prisma.user.findUnique({ where: { id: body.userId }, include: { wallet: true } })
      : await app.prisma.user.findFirst({
          where: body.keyword
            ? {
                OR: [
                  { username: { equals: body.keyword, mode: 'insensitive' } },
                  { nickname: { equals: body.keyword, mode: 'insensitive' } },
                  { email: { equals: body.keyword, mode: 'insensitive' } },
                ]
              }
            : undefined,
          include: { wallet: true }
        })

    if (!user) throw app.httpErrors.notFound('未找到待充值用户')

    const note = body.note?.trim() || '管理员测试充值'
    const reference = `admin_test_topup_${Date.now().toString(36)}`
    const transaction = await app.prisma.$transaction(async (prismaTx) => {
      const created = await prismaTx.transaction.create({
        data: {
          userId: user.id,
          kind: 'TOPUP',
          amount: body.amount,
          status: 'SUCCESS',
          description: `${note}（${body.channel}）`,
          reference,
          metadata: {
            source: 'admin_test_topup',
            operatorId: req.user!.sub,
            channel: body.channel,
            note,
          }
        }
      })

      await prismaTx.wallet.upsert({
        where: { userId: user.id },
        create: { userId: user.id, cashCny: body.amount },
        update: { cashCny: { increment: body.amount } }
      })

      await createAuditLog(app, {
        actorId: req.user?.sub,
        entityType: 'transaction',
        entityId: created.id,
        action: 'admin.finance.test_topup',
        payload: { userId: user.id, amount: body.amount, channel: body.channel, note }
      })

      return created
    })

    const wallet = await app.prisma.wallet.findUnique({ where: { userId: user.id } })
    await notifyUser(app, user.id, '测试充值已到账', `平台已补入测试余额 ${body.amount} 元，可继续完成本地联调。`, '/profile?tab=wallet')

    return {
      ok: true,
      item: {
        transactionId: transaction.id,
        userId: user.id,
        userLabel: user.nickname || user.username || user.email || user.id,
        amount: Number(body.amount),
        channel: body.channel,
        reference,
        note,
        wallet: {
          cash: Number(wallet?.cashCny || 0),
          frozen: Number(wallet?.frozenCny || 0),
          available: Number(wallet?.cashCny || 0) - Number(wallet?.frozenCny || 0),
        },
        createdAt: transaction.createdAt,
      }
    }
  })

  app.get('/admin/orders', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'refunded']).default('all'),
      query: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.ServiceOrderWhereInput = {}
    if (q.status !== 'all') where.status = q.status.toUpperCase() as any
    if (q.query) {
      where.OR = [
        { service: { title: { contains: q.query, mode: 'insensitive' } } },
        { buyer: { username: { contains: q.query, mode: 'insensitive' } } },
        { buyer: { nickname: { contains: q.query, mode: 'insensitive' } } },
        { seller: { username: { contains: q.query, mode: 'insensitive' } } },
        { seller: { nickname: { contains: q.query, mode: 'insensitive' } } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.serviceOrder.count({ where }),
      app.prisma.serviceOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          service: true,
          buyer: true,
          seller: true,
        }
      })
    ])

    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializeOrder) }
  })

  app.post('/admin/orders/:id/dispute', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({
      action: z.enum(['refund', 'extend_receipt', 'reject']),
      reason: z.string().max(300).optional(),
    }).parse(req.body)

    const order = await app.prisma.serviceOrder.findUnique({
      where: { id },
      include: { service: true, buyer: true, seller: true }
    })
    if (!order) throw app.httpErrors.notFound('订单不存在')

    if (body.action === 'refund') {
      if (['COMPLETED', 'REFUNDED', 'CANCELLED'].includes(String(order.status))) {
        throw app.httpErrors.badRequest('当前订单状态不支持后台直接退款')
      }
      await app.prisma.$transaction(async (prismaTx) => {
        await prismaTx.serviceOrder.update({ where: { id }, data: { status: 'REFUNDED' } })
        await prismaTx.wallet.update({ where: { userId: order.buyerId }, data: { frozenCny: { decrement: order.amount } } })
        await prismaTx.transaction.updateMany({
          where: { userId: order.buyerId, kind: 'BUY', reference: id, status: 'PENDING' },
          data: { status: 'CANCELLED', description: `服务订单 ${id.slice(-8)} 已由管理员退款` }
        })
        await prismaTx.transaction.create({
          data: {
            userId: order.buyerId,
            kind: 'REFUND',
            amount: Number(order.amount),
            status: 'SUCCESS',
            description: `订单 ${id.slice(-8)} 管理员退款`,
            reference: id,
            metadata: { actorId: req.user?.sub, reason: body.reason || null }
          }
        })
        await prismaTx.settlementLedger.create({
          data: {
            userId: order.buyerId,
            serviceOrderId: id,
            kind: 'SERVICE_HOLD',
            amount: order.amount,
            direction: 'UNFREEZE',
            balanceDelta: Number(order.amount),
            description: `订单 ${id.slice(-8)} 纠纷退款，释放冻结资金`,
            metadata: { actorId: req.user?.sub, reason: body.reason || null, refund: true }
          }
        })
      })
    }

    await createAuditLog(app, {
      actorId: req.user?.sub,
      entityType: 'service_order',
      entityId: id,
      action: `ADMIN_ORDER_DISPUTE_${body.action.toUpperCase()}`,
      payload: { reason: body.reason || null, previousStatus: order.status }
    })

    await Promise.all([
      notifyUser(app, order.buyerId, `订单 ${id.slice(-8)} 纠纷处理结果`, body.reason || `平台已对订单执行 ${body.action} 处理。`, `/orders/${id}`),
      notifyUser(app, order.sellerId, `订单 ${id.slice(-8)} 纠纷处理结果`, body.reason || `平台已对订单执行 ${body.action} 处理。`, `/orders/${id}`),
    ])

    const fresh = await app.prisma.serviceOrder.findUnique({ where: { id }, include: { service: true, buyer: true, seller: true } })
    return { item: serializeOrder(fresh || order), resolution: body.action }
  })

  app.get('/admin/system/logs', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      entityType: z.string().trim().optional(),
      action: z.string().trim().optional(),
    }).parse(req.query || {})

    const where: Prisma.AuditLogWhereInput = {}
    if (q.entityType) where.entityType = q.entityType
    if (q.action) where.action = q.action

    const [total, items] = await Promise.all([
      app.prisma.auditLog.count({ where }),
      app.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { actor: true } })
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map((item) => ({
        id: item.id,
        entityType: item.entityType,
        entityId: item.entityId,
        action: item.action,
        visibility: item.visibility,
        payload: item.payload,
        createdAt: item.createdAt,
        actor: item.actor
          ? {
              id: item.actor.id,
              username: item.actor.username,
              nickname: item.actor.nickname,
              avatar: item.actor.avatar,
            }
          : null,
      }))
    }
  })

  app.get('/admin/system/monitor', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const [
      postgresReady,
      redisReady,
      activeUsers15m,
      sessionsActive,
      pendingAlerts,
      latestFailures,
    ] = await Promise.all([
      app.prisma.$queryRaw`SELECT 1`,
      app.redis.ping(),
      app.prisma.user.count({ where: { lastLoginAt: { gte: new Date(Date.now() - 15 * 60 * 1000) }, deletedAt: null } }),
      app.prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
      Promise.all([
        app.prisma.withdrawalRequest.count({ where: { status: 'RISK_BLOCKED' } }),
        app.prisma.bankAccount.count({ where: { status: 'RISK_HOLD' } }),
        app.prisma.userVerification.count({ where: { status: 'RISK_REVIEW' } }),
      ]),
      app.prisma.aiUsage.findMany({
        where: { status: { not: 'success' } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, provider: true, scene: true, status: true, errorMessage: true, createdAt: true, userId: true }
      })
    ])

    return {
      services: {
        postgres: postgresReady ? 'up' : 'down',
        redis: redisReady === 'PONG' ? 'up' : 'down',
      },
      usage: {
        activeUsers15m,
        sessionsActive,
      },
      alerts: {
        withdrawalsRiskBlocked: pendingAlerts[0],
        bankRiskHold: pendingAlerts[1],
        verificationRiskReview: pendingAlerts[2],
      },
      recentErrors: latestFailures,
      generatedAt: new Date().toISOString(),
    }
  })

  /* ===== 公告管理 CRUD（独立于帖子审核流程） ===== */

  /** 获取公告列表 */
  app.get('/admin/announcements', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
      status: z.enum(['all', 'published', 'draft', 'hidden']).default('all'),
    }).parse(req.query || {})

    const where: any = { type: 'ANNOUNCEMENT' }
    if (q.status === 'published') { where.deletedAt = null; where.visibility = 'PUBLIC' }
    if (q.status === 'draft') { where.deletedAt = null; where.visibility = 'PRIVATE' }
    if (q.status === 'hidden') { where.deletedAt = null; where.visibility = 'UNLISTED' }
    if (q.status === 'all') where.deletedAt = null

    const [total, items] = await Promise.all([
      app.prisma.post.count({ where }),
      app.prisma.post.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { author: true, noteSources: true },
      })
    ])
    return { total, page: q.page, pageSize: q.pageSize, hasMore: q.page * q.pageSize < total, items: items.map(serializePostDetail) }
  })

  /** 创建公告（管理员直接发布，不走审核） */
  app.post('/admin/announcements', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({
      title: z.string().min(1).max(200),
      contentMarkdown: z.string().default(''),
      visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
    }).parse(req.body || {})

    const post = await app.prisma.post.create({
      data: {
        authorId: req.user!.sub,
        title: body.title,
        contentMarkdown: body.contentMarkdown,
        excerpt: body.contentMarkdown.replace(/[#*_`>\[\]]/g, '').slice(0, 200),
        type: 'ANNOUNCEMENT',
        visibility: body.visibility,
        publishedAt: body.visibility === 'PUBLIC' ? new Date() : null,
        tags: ['公告'],
      },
      include: { author: true, noteSources: true },
    })
    if (post.visibility === 'PUBLIC') {
      await upsertAnnouncementSiteConfig(app, post, req.user!.sub)
    }
    return { item: serializePostDetail(post) }
  })

  /** 更新公告内容 */
  app.put('/admin/announcements/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({
      title: z.string().min(1).max(200).optional(),
      contentMarkdown: z.string().optional(),
    }).parse(req.body || {})

    const post = await app.prisma.post.findUnique({ where: { id } })
    if (!post || post.type !== 'ANNOUNCEMENT') throw app.httpErrors.notFound('公告不存在')

    const data: any = {}
    if (body.title !== undefined) data.title = body.title
    if (body.contentMarkdown !== undefined) {
      data.contentMarkdown = body.contentMarkdown
      data.excerpt = body.contentMarkdown.replace(/[#*_`>\[\]]/g, '').slice(0, 200)
    }
    const updated = await app.prisma.post.update({ where: { id }, data, include: { author: true, noteSources: true } })
    if (updated.visibility === 'PUBLIC' && !updated.deletedAt) {
      await upsertAnnouncementSiteConfig(app, updated, req.user!.sub)
    }
    return { item: serializePostDetail(updated) }
  })

  /** 发布公告（草稿 → PUBLIC） */
  app.post('/admin/announcements/:id/publish', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const post = await app.prisma.post.findUnique({ where: { id } })
    if (!post || post.type !== 'ANNOUNCEMENT') throw app.httpErrors.notFound('公告不存在')
    const updated = await app.prisma.post.update({
      where: { id },
      data: { visibility: 'PUBLIC', publishedAt: post.publishedAt || new Date(), deletedAt: null },
      include: { author: true, noteSources: true },
    })
    await upsertAnnouncementSiteConfig(app, updated, req.user!.sub)
    return { item: serializePostDetail(updated) }
  })

  /** 下架公告（PUBLIC → PRIVATE，不删除） */
  app.post('/admin/announcements/:id/unpublish', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const post = await app.prisma.post.findUnique({ where: { id } })
    if (!post || post.type !== 'ANNOUNCEMENT') throw app.httpErrors.notFound('公告不存在')
    const updated = await app.prisma.post.update({
      where: { id },
      data: { visibility: 'PRIVATE', deletedAt: null },
      include: { author: true, noteSources: true },
    })
    await syncLatestPublishedAnnouncementConfig(app, req.user!.sub)
    return { item: serializePostDetail(updated) }
  })

  /** 删除公告（硬删除） */
  app.delete('/admin/announcements/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const post = await app.prisma.post.findUnique({ where: { id } })
    if (!post || post.type !== 'ANNOUNCEMENT') throw app.httpErrors.notFound('公告不存在')
    await app.prisma.post.delete({ where: { id } })
    if (post.visibility === 'PUBLIC' && !post.deletedAt) {
      await syncLatestPublishedAnnouncementConfig(app, req.user!.sub)
    }
    return { ok: true }
  })

  /* ===== 公告发布时推送全站通知 ===== */
  app.post('/admin/announcements/notify', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)

    const body = z.object({
      postId: z.string().min(1),
      title: z.string().min(1),
      summary: z.string().default(''),
      contentMarkdown: z.string().optional(),
    }).parse(req.body || {})

    const admin = await app.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { id: true, nickname: true, username: true, avatar: true },
    })
    const adminName = admin?.nickname || admin?.username || '管理员'
    const adminAvatar = admin?.avatar || null

    // 获取所有活跃用户 ID
    const users = await app.prisma.user.findMany({
      where: { deletedAt: null },
      select: { id: true },
    })

    // 批量创建通知（使用 PUBLISH 类型区分审核类 SYSTEM 通知）
    const notifications = users.map(u => ({
      userId: u.id,
      type: 'PUBLISH' as const,
      title: body.title,
      body: body.summary.slice(0, 500),
      avatar: adminAvatar,
      refUrl: `/posts/${body.postId}`,
      read: false,
      metadata: {
        actorName: adminName,
        actorAvatar: adminAvatar,
        actorSubtitle: '官方公告',
        listTitle: body.title,
        listSummary: body.summary.slice(0, 200),
        detailTitle: body.title,
        detailBody: body.summary,
        detailMarkdown: body.contentMarkdown || '',
        official: true,
        sourceTitle: '全站公告',
      },
    }))

    if (notifications.length > 0) {
      await app.prisma.notification.createMany({ data: notifications })
    }

    return { ok: true, notified: notifications.length }
  })

  /* ===== 管理员独立资料（AdminProfile，与社区 User 表完全隔离） ===== */

  /** 获取管理员展示资料 */
  app.get('/admin/profile', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const adminId = req.user!.sub
    if (!app.prisma.adminProfile) throw app.httpErrors.serviceUnavailable('AdminProfile 表未就绪，请执行 prisma migrate deploy')
    try {
      const profile = await app.prisma.adminProfile.findUnique({ where: { adminId } })
      return {
        adminId,
        displayName: profile?.displayName ?? '管理员',
        avatar: profile?.avatar ?? null,
        bio: profile?.bio ?? null,
      }
    } catch (e: any) {
      if (e.code === 'P2021') throw app.httpErrors.serviceUnavailable('AdminProfile 表不存在，请执行 prisma migrate deploy')
      throw e
    }
  })

  /** 更新管理员展示资料（upsert） */
  app.put('/admin/profile', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const adminId = req.user!.sub
    if (!app.prisma.adminProfile) throw app.httpErrors.serviceUnavailable('AdminProfile 表未就绪，请执行 prisma migrate deploy')
    const body = z.object({
      displayName: z.string().min(1).max(50).optional(),
      avatar: z.string().url().or(z.string().startsWith('/')).optional().nullable(),
      bio: z.string().max(200).optional().nullable(),
    }).parse(req.body || {})

    const data: any = {}
    if (body.displayName !== undefined) data.displayName = body.displayName
    if (body.avatar !== undefined) data.avatar = body.avatar
    if (body.bio !== undefined) data.bio = body.bio

    try {
      const profile = await app.prisma.adminProfile.upsert({
        where: { adminId },
        update: { ...data, updatedAt: new Date() },
        create: { adminId, displayName: '管理员', ...data },
      })
      return {
        adminId: profile.adminId,
        displayName: profile.displayName,
        avatar: profile.avatar,
        bio: profile.bio,
      }
    } catch (e: any) {
      if (e.code === 'P2021') throw app.httpErrors.serviceUnavailable('AdminProfile 表不存在，请执行 prisma migrate deploy')
      throw e
    }
  })

  /** 上传管理员头像（multipart，存入本地文件系统并更新 AdminProfile.avatar） */
  app.post('/admin/profile/avatar', { preHandler: app.authenticate }, async (req, reply) => {
    requireAdmin(app, req.user)
    const adminId = req.user!.sub
    if (!app.prisma.adminProfile) throw app.httpErrors.serviceUnavailable('AdminProfile 表未就绪，请执行 prisma migrate deploy')

    const data = await req.file()
    if (!data) return reply.badRequest('请上传图片文件')

    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']
    if (!allowed.includes(data.mimetype)) return reply.badRequest('仅支持 JPEG/PNG/GIF/WebP/AVIF 格式')

    const here = path.dirname(fileURLToPath(import.meta.url))
    const uploadsRoot = path.resolve(here, '../../', env.UPLOAD_DIR)
    await fsp.mkdir(uploadsRoot, { recursive: true })

    const ext = path.extname(data.filename) || '.png'
    const key = `avatars/admin_${adminId}_${nanoid(8)}${ext}`
    const full = path.join(uploadsRoot, key)
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await pipeline(data.file, createWriteStream(full))

    const stat = await fsp.stat(full)
    if (stat.size > 5 * 1024 * 1024) {
      await fsp.unlink(full).catch(() => {})
      return reply.badRequest('头像文件不能超过 5MB')
    }

    try {
      // 清理旧的管理员头像文件
      const existing = await app.prisma.adminProfile.findUnique({ where: { adminId }, select: { avatar: true } })
      if (existing?.avatar && existing.avatar.startsWith('/uploads/avatars/')) {
        const oldPath = path.join(uploadsRoot, existing.avatar.replace('/uploads/', ''))
        await fsp.unlink(oldPath).catch(() => {})
      }

      const avatarUrl = `/uploads/${key}`
      await app.prisma.adminProfile.upsert({
        where: { adminId },
        update: { avatar: avatarUrl, updatedAt: new Date() },
        create: { adminId, displayName: '管理员', avatar: avatarUrl },
      })
      return { url: avatarUrl }
    } catch (e: any) {
      // 数据库写入失败时，清理已上传的临时文件，避免孤立文件积累
      await fsp.unlink(full).catch(() => {})
      if (e.code === 'P2021') throw app.httpErrors.serviceUnavailable('AdminProfile 表不存在，请执行 prisma migrate deploy')
      throw e
    }
  })

  /* ===== 站点配置（SiteConfig）===== */

  /** 上传站点配置图片（Banner 图片等），返回可访问的 URL */
  app.post('/admin/site-config/upload', { preHandler: app.authenticate }, async (req, reply) => {
    requireAdmin(app, req.user)
    const data = await req.file()
    if (!data) return reply.badRequest('请上传图片文件')
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']
    if (!allowed.includes(data.mimetype)) return reply.badRequest('仅支持 JPEG/PNG/GIF/WebP/AVIF 格式')
    const here = path.dirname(fileURLToPath(import.meta.url))
    const uploadsRoot = path.resolve(here, '../../', env.UPLOAD_DIR)
    await fsp.mkdir(path.join(uploadsRoot, 'site-config'), { recursive: true })
    const ext = path.extname(data.filename) || '.jpg'
    const key = `site-config/${nanoid(16)}${ext}`
    const full = path.join(uploadsRoot, key)
    await pipeline(data.file, createWriteStream(full))
    const stat = await fsp.stat(full)
    if (stat.size > 10 * 1024 * 1024) {
      await fsp.unlink(full).catch(() => {})
      return reply.badRequest('图片文件不能超过 10MB')
    }
    return { url: `/uploads/${key}` }
  })

  /** 管理员读取站点配置（单个 key） */
  app.get('/admin/site-config/:key', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { key } = req.params as { key: string }
    const config = await app.prisma.siteConfig.findUnique({ where: { key } })
    return { key, value: config?.value ?? null, updatedAt: config?.updatedAt ?? null }
  })

  /** 管理员写入/更新站点配置（单个 key） */
  app.put('/admin/site-config/:key', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { key } = req.params as { key: string }
    const allowedKeys = ['announcement', 'weekly_tool', 'video_banner']
    if (!allowedKeys.includes(key)) throw app.httpErrors.badRequest(`不支持的配置键：${key}`)
    const body = z.object({ value: z.any() }).parse(req.body || {})

    // 写入时强校验：避免轮播图/周推工具指向已下架或不存在的资源
    let validatedValue: any = body.value
    if (key === 'weekly_tool' && body.value) {
      const payload = body.value as { id?: string; slug?: string }
      const toolId = payload?.id || payload?.slug
      if (!toolId) throw app.httpErrors.badRequest('weekly_tool 必须提供有效的 id 或 slug')
      const tool = await app.prisma.tool.findFirst({
        where: { OR: [{ id: toolId }, { slug: toolId }] },
        select: { id: true, status: true, name: true, tagline: true, description: true, icon: true, cover: true, slug: true },
      })
      if (!tool) throw app.httpErrors.badRequest(`weekly_tool 指向的工具不存在：${toolId}`)
      if (tool.status !== 'published') throw app.httpErrors.badRequest(`weekly_tool 指向的工具未上架（status=${tool.status}）`)
      // 标准化为最新工具元数据，避免前端缓存过期的描述/封面
      validatedValue = { id: tool.id, slug: tool.slug, name: tool.name, tagline: tool.tagline, description: tool.description, icon: tool.icon, cover: tool.cover }
    } else if (key === 'video_banner') {
      if (!Array.isArray(body.value)) throw app.httpErrors.badRequest('video_banner 必须是数组')
      const slideSchema = z.object({
        id: z.string().optional(),
        imageUrl: z.string().min(1, '轮播图必须有 imageUrl'),
        serverUrl: z.string().optional(),
        title: z.string().max(200).optional().default(''),
        link: z.string().max(2000).optional().default(''),
        order: z.number().int().optional(),
        uploading: z.boolean().optional(),
      })
      const slides = z.array(slideSchema).max(20).parse(body.value)
      // 拒绝仍在上传中的 slide；拒绝 dataURL（避免 JSON 膨胀）
      for (const s of slides) {
        if (s.uploading) throw app.httpErrors.badRequest('存在仍在上传中的轮播图，请等待全部完成后再保存')
        const finalUrl = s.serverUrl || s.imageUrl
        if (finalUrl.startsWith('data:')) throw app.httpErrors.badRequest('轮播图必须上传到服务器（不能直接保存 data URL）')
      }
      validatedValue = slides.map((s, i) => ({
        id: s.id || `slide_${i}_${Date.now()}`,
        imageUrl: s.serverUrl || s.imageUrl,
        serverUrl: s.serverUrl || s.imageUrl,
        title: s.title || '',
        link: s.link || '',
        order: typeof s.order === 'number' ? s.order : i,
      }))
    } else if (key === 'announcement') {
      // 公告：限制长度，避免被滥用
      if (body.value !== null && typeof body.value === 'object') {
        const ann = z.object({
          title: z.string().max(200).optional(),
          content: z.string().max(5000).optional(),
          link: z.string().max(2000).optional(),
          active: z.boolean().optional(),
        }).parse(body.value)
        validatedValue = ann
      } else if (typeof body.value === 'string') {
        if (body.value.length > 5000) throw app.httpErrors.badRequest('公告内容过长（>5000 字）')
      }
    }

    const config = await app.prisma.siteConfig.upsert({
      where: { key },
      update: { value: validatedValue, updatedBy: req.user!.sub },
      create: { key, value: validatedValue, updatedBy: req.user!.sub },
    })
    await broadcastSiteConfigUpdate(key, config.value, config.updatedAt)
    return { key, value: config.value, updatedAt: config.updatedAt }
  })

  /* ===== AI 工具管理 CRUD ===== */

  /** 新增 AI 工具（管理员直接创建，状态默认 published） */
  app.post('/admin/tools', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const featureItemSchema = z.object({ icon: z.string().max(10).default('🔧'), label: z.string().trim().max(30) })
    const planItemSchema = z.object({ name: z.string().trim().max(30), price: z.string().trim().max(50), desc: z.string().trim().max(200), highlight: z.boolean().optional() })
    const usageSectionSchema = z.object({ title: z.string().trim().max(100), body: z.string().trim().max(2000) })
    const faqItemSchema = z.object({ q: z.string().trim().max(200), a: z.string().trim().max(1000) })
    const quickLinkSchema = z.object({ icon: z.string().max(10).default('🌐'), label: z.string().trim().max(30), url: z.string().trim().url().optional() })

    const body = z.object({
      name:            z.string().trim().min(1).max(100),
      slug:            z.string().trim().min(1).max(100).regex(/^[a-z0-9-]+$/).optional(),
      tagline:         z.string().trim().max(200).optional(),
      description:     z.string().trim().min(1),
      category:        z.string().trim().min(1).max(50),
      pricing:         z.enum(['free', 'freemium', 'paid']).default('free'),
      url:             z.string().trim().url(),
      icon:            z.string().trim().optional(),
      cover:           z.string().trim().optional(),
      tags:            z.array(z.string().trim().max(30)).max(10).default([]),
      status:          z.enum(['pending', 'published', 'paused', 'rejected']).default('published'),
      // 详情页内容字段
      introHeading:    z.string().trim().max(100).optional(),
      introParagraphs: z.array(z.string().trim().max(2000)).max(10).default([]),
      features:        z.array(featureItemSchema).max(8).default([]),
      featureBullets:  z.array(z.string().trim().max(200)).max(10).default([]),
      plans:           z.array(planItemSchema).max(5).default([]),
      usageSections:   z.array(usageSectionSchema).max(10).default([]),
      codeExample:     z.string().trim().max(5000).optional(),
      faqItems:        z.array(faqItemSchema).max(20).default([]),
      quickLinks:      z.array(quickLinkSchema).max(6).default([]),
      tutorials:       z.array(z.object({
        sourceType: z.enum(['post', 'video', 'column']),
        sourceId:   z.string().trim().min(1),
        sortOrder:  z.number().int().default(0),
      })).max(20).default([]),
    }).parse(req.body)

    const slug = body.slug || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + nanoid(6)
    const { tutorials, ...toolFields } = body
    const tool = await app.prisma.tool.create({
      data: {
        authorId:    req.user!.sub,
        ...toolFields,
        slug,
        tutorials: {
          create: tutorials.map((t, i) => ({
            sourceType: t.sourceType,
            sourceId:   t.sourceId,
            sortOrder:  t.sortOrder ?? i,
          }))
        }
      },
      include: { tutorials: true }
    })
    await createAuditLog(app, { actorId: req.user!.sub, entityType: 'tool', entityId: tool.id, action: 'admin.tool.create', payload: { name: tool.name } })
    return { tool: serializeAdminTool(tool) }
  })

  /** 更新 AI 工具 */
  app.put('/admin/tools/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const featureItemSchema = z.object({ icon: z.string().max(10).default('🔧'), label: z.string().trim().max(30) })
    const planItemSchema = z.object({ name: z.string().trim().max(30), price: z.string().trim().max(50), desc: z.string().trim().max(200), highlight: z.boolean().optional() })
    const usageSectionSchema = z.object({ title: z.string().trim().max(100), body: z.string().trim().max(2000) })
    const faqItemSchema = z.object({ q: z.string().trim().max(200), a: z.string().trim().max(1000) })
    const quickLinkSchema = z.object({ icon: z.string().max(10).default('🌐'), label: z.string().trim().max(30), url: z.string().trim().url().optional() })

    const body = z.object({
      name:            z.string().trim().min(1).max(100).optional(),
      slug:            z.string().trim().min(1).max(100).regex(/^[a-z0-9-]+$/).optional(),
      tagline:         z.string().trim().max(200).optional(),
      description:     z.string().trim().min(1).optional(),
      category:        z.string().trim().min(1).max(50).optional(),
      pricing:         z.enum(['free', 'freemium', 'paid']).optional(),
      url:             z.string().trim().url().optional(),
      icon:            z.string().trim().optional().nullable(),
      cover:           z.string().trim().optional().nullable(),
      tags:            z.array(z.string().trim().max(30)).max(10).optional(),
      status:          z.enum(['pending', 'published', 'paused', 'rejected']).optional(),
      // 详情页内容字段
      introHeading:    z.string().trim().max(100).optional().nullable(),
      introParagraphs: z.array(z.string().trim().max(2000)).max(10).optional(),
      features:        z.array(featureItemSchema).max(8).optional(),
      featureBullets:  z.array(z.string().trim().max(200)).max(10).optional(),
      plans:           z.array(planItemSchema).max(5).optional(),
      usageSections:   z.array(usageSectionSchema).max(10).optional(),
      codeExample:     z.string().trim().max(5000).optional().nullable(),
      faqItems:        z.array(faqItemSchema).max(20).optional(),
      quickLinks:      z.array(quickLinkSchema).max(6).optional(),
      tutorials:       z.array(z.object({
        sourceType: z.enum(['post', 'video', 'column']),
        sourceId:   z.string().trim().min(1),
        sortOrder:  z.number().int().default(0),
      })).max(20).optional(),
    }).parse(req.body)

    const existing = await app.prisma.tool.findUnique({ where: { id } })
    if (!existing) throw app.httpErrors.notFound('工具不存在')

    const { tutorials, ...toolData } = body
    const tool = await app.prisma.tool.update({
      where: { id },
      data: {
        ...toolData,
        ...(tutorials !== undefined ? {
          tutorials: {
            deleteMany: {},
            create: tutorials.map((t, i) => ({
              sourceType: t.sourceType,
              sourceId:   t.sourceId,
              sortOrder:  t.sortOrder ?? i,
            }))
          }
        } : {})
      },
      include: { tutorials: true }
    })
    await createAuditLog(app, { actorId: req.user!.sub, entityType: 'tool', entityId: id, action: 'admin.tool.update', payload: { name: tool.name } })
    return { tool: serializeAdminTool(tool) }
  })

  /** 删除 AI 工具 */
  app.delete('/admin/tools/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const existing = await app.prisma.tool.findUnique({ where: { id } })
    if (!existing) throw app.httpErrors.notFound('工具不存在')
    await app.prisma.tool.delete({ where: { id } })
    await createAuditLog(app, { actorId: req.user!.sub, entityType: 'tool', entityId: id, action: 'admin.tool.delete', payload: { name: existing.name } })
    return { ok: true }
  })

  /** 搜索已审核的帖子/视频/专栏（用于关联教程选择器） */
  app.get('/admin/tools/tutorial-search', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      keyword:  z.string().trim().default(''),
      type:     z.enum(['post', 'video', 'column', 'all']).default('all'),
      pageSize: z.coerce.number().int().min(1).max(50).default(20),
    }).parse(req.query || {})

    const kw = q.keyword
    const results: Array<{ id: string; type: string; title: string; cover?: string | null; author?: string; tags?: string[] }> = []

    if (q.type === 'all' || q.type === 'post') {
      const posts = await app.prisma.post.findMany({
        where: {
          deletedAt: null,
          reviewStatus: 'approved',
          visibility: 'PUBLIC',
          ...(kw ? { OR: [{ title: { contains: kw, mode: 'insensitive' } }, { excerpt: { contains: kw, mode: 'insensitive' } }] } : {})
        },
        select: { id: true, title: true, cover: true, tags: true, author: { select: { nickname: true } } },
        orderBy: { publishedAt: 'desc' },
        take: q.pageSize,
      })
      results.push(...posts.map(p => ({ id: p.id, type: 'post', title: p.title, cover: p.cover, author: p.author?.nickname || '', tags: p.tags })))
    }

    if (q.type === 'all' || q.type === 'video') {
      const videos = await app.prisma.video.findMany({
        where: {
          publishedAt: { not: null },
          ...(kw ? { OR: [{ title: { contains: kw, mode: 'insensitive' } }, { description: { contains: kw, mode: 'insensitive' } }] } : {})
        },
        select: { id: true, title: true, cover: true, tags: true, author: { select: { nickname: true } } },
        orderBy: { publishedAt: 'desc' },
        take: q.pageSize,
      })
      results.push(...videos.map(v => ({ id: v.id, type: 'video', title: v.title, cover: v.cover, author: v.author?.nickname || '', tags: v.tags })))
    }

    if (q.type === 'all' || q.type === 'column') {
      const columns = await app.prisma.column.findMany({
        where: {
          status: 'active',
          ...(kw ? { OR: [{ title: { contains: kw, mode: 'insensitive' } }, { description: { contains: kw, mode: 'insensitive' } }] } : {})
        },
        select: { id: true, title: true, cover: true, author: { select: { nickname: true } } },
        orderBy: { createdAt: 'desc' },
        take: q.pageSize,
      })
      results.push(...columns.map(c => ({ id: c.id, type: 'column', title: c.title, cover: c.cover, author: c.author?.nickname || '', tags: [] })))
    }

    return { items: results.slice(0, q.pageSize * (q.type === 'all' ? 3 : 1)) }
  })

  /** 获取工具的关联教程（含详情） */
  app.get('/admin/tools/:id/tutorials', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const tutorials = await app.prisma.toolTutorial.findMany({
      where: { toolId: id },
      orderBy: { sortOrder: 'asc' },
    })
    // 批量获取详情
    const enriched = await Promise.all(tutorials.map(async (t) => {
      let detail: any = null
      if (t.sourceType === 'post') {
        detail = await app.prisma.post.findUnique({ where: { id: t.sourceId }, select: { id: true, title: true, cover: true, tags: true, author: { select: { nickname: true } } } })
      } else if (t.sourceType === 'video') {
        detail = await app.prisma.video.findUnique({ where: { id: t.sourceId }, select: { id: true, title: true, cover: true, tags: true, author: { select: { nickname: true } } } })
      } else if (t.sourceType === 'column') {
        detail = await app.prisma.column.findUnique({ where: { id: t.sourceId }, select: { id: true, title: true, cover: true, author: { select: { nickname: true } } } })
      }
      return { ...t, detail }
    }))
    return { items: enriched }
  })
}

/** 序列化 AI 工具（管理端用） */
function serializeAdminTool(tool: any) {
  return {
    id:              tool.id,
    name:            tool.name,
    slug:            tool.slug,
    tagline:         tool.tagline,
    description:     tool.description,
    category:        tool.category,
    pricing:         tool.pricing,
    url:             tool.url,
    icon:            tool.icon,
    cover:           tool.cover,
    tags:            tool.tags,
    status:          tool.status,
    stars:           tool.stars,
    reviewsCount:    tool.reviewsCount,
    createdAt:       tool.createdAt,
    updatedAt:       tool.updatedAt,
    // 详情页内容字段
    introHeading:    tool.introHeading,
    introParagraphs: tool.introParagraphs || [],
    features:        tool.features || [],
    featureBullets:  tool.featureBullets || [],
    plans:           tool.plans || [],
    usageSections:   tool.usageSections || [],
    codeExample:     tool.codeExample,
    faqItems:        tool.faqItems || [],
    quickLinks:      tool.quickLinks || [],
    tutorials:       (tool.tutorials || []).map((t: any) => ({
      id:         t.id,
      sourceType: t.sourceType,
      sourceId:   t.sourceId,
      sortOrder:  t.sortOrder,
    }))
  }
}

/* ===== 公开站点配置读取（无需登录）===== */
export function registerSiteConfigPublicRoutes(app: FastifyInstance) {
  /** 公开读取站点配置（供社区前端调用） */
  app.get('/site-config/:key', async (req, reply) => {
    reply.header('Cache-Control', 'no-store, max-age=0')
    const { key } = req.params as { key: string }
    const allowedKeys = ['announcement', 'weekly_tool', 'video_banner']
    if (!allowedKeys.includes(key)) return reply.badRequest(`不支持的配置键：${key}`)
    try {
      const config = await app.prisma.siteConfig.findUnique({ where: { key } })
      let value = config?.value ?? null
      // 读取兜底：被引用的工具如果已下架/删除，自动从展示中剔除，避免脏数据
      if (key === 'weekly_tool' && value && typeof value === 'object') {
        const toolId = (value as any).id || (value as any).slug
        if (toolId) {
          const tool = await app.prisma.tool.findFirst({
            where: { OR: [{ id: toolId }, { slug: toolId }], status: 'published' },
            select: { id: true },
          }).catch(() => null)
          if (!tool) value = null
        }
      }
      return { key, value, updatedAt: config?.updatedAt ?? null }
    } catch {
      return { key, value: null, updatedAt: null }
    }
  })

  /**
   * 公开首页统计（登录/注册弹窗左侧展示）
   * - activeUsers   = 30 天内有登录的用户数
   * - learningItems = 帖子 + 视频（学习内容）
   * - aiResources   = 模型 + idea + skills + mcp（AI 资源）
   * 结果使用 Redis 缓存 24 小时，避免每次访问都触 DB。
   */
  app.get('/site/stats', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600')
    const CACHE_KEY = 'site:stats:v1'
    const TTL_SECONDS = 24 * 60 * 60
    try {
      const { redis } = await import('../db/redis.js')
      const cached = await redis.get(CACHE_KEY)
      if (cached) {
        try { return JSON.parse(cached) } catch { /* fallthrough */ }
      }
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      const [activeUsers, posts, videos, models, ideas, skills, mcps] = await Promise.all([
        app.prisma.user.count({ where: { deletedAt: null, lastLoginAt: { gte: since } } }).catch(() => 0),
        app.prisma.post.count({ where: { deletedAt: null, visibility: 'PUBLIC' as any } }).catch(() => 0),
        app.prisma.video.count().catch(() => 0),
        app.prisma.model.count().catch(() => 0),
        app.prisma.idea.count().catch(() => 0),
        app.prisma.skill.count().catch(() => 0),
        app.prisma.mcpServer.count().catch(() => 0),
      ])
      const payload = {
        activeUsers,
        learningItems: posts + videos,
        aiResources: models + ideas + skills + mcps,
        breakdown: { posts, videos, models, ideas, skills, mcps },
        updatedAt: new Date().toISOString(),
      }
      await redis.set(CACHE_KEY, JSON.stringify(payload), 'EX', TTL_SECONDS)
      return payload
    } catch {
      return { activeUsers: 0, learningItems: 0, aiResources: 0, breakdown: {}, updatedAt: new Date().toISOString() }
    }
  })
}

// ============================================================
// 模型市场管理 — 辅助函数与路由（追加到 registerAdminRoutes 外部）
// ============================================================

function serializeMarketModel(item: any) {
  return {
    id: item.id,
    modelKey: item.modelKey,
    provider: item.provider,
    vendor: item.vendor ?? null,
    modelType: item.modelType ?? '',
    name: item.name,
    description: item.description,
    inputPriceCny: item.inputPriceCny ?? 0,
    outputPriceCny: item.outputPriceCny ?? 0,
    platformFeeRate: item.platformFeeRate ?? 0.03,
    inputPriceText: item.inputPriceText,
    outputPriceText: item.outputPriceText,
    contextWindow: item.contextWindow,
    latencyText: item.latencyText,
    successRateText: item.successRateText,
    maxOutputText: item.maxOutputText,
    rating: item.rating,
    ratingCount: item.ratingCount,
    capabilityTags: Array.isArray(item.capabilityTags) ? item.capabilityTags : [],
    useCases: Array.isArray(item.useCases) ? item.useCases : [],
    modalities: Array.isArray(item.modalities) ? item.modalities : [],
    trainingCutoff: item.trainingCutoff ?? null,
    rpmLimitText: item.rpmLimitText ?? null,
    tpmLimitText: item.tpmLimitText ?? null,
    concurrencyText: item.concurrencyText ?? null,
    featureSupportText: item.featureSupportText ?? null,
    communityReview: item.communityReview ?? null,
    status: item.status,
    sortOrder: item.sortOrder,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

const MarketModelBodySchema = z.object({
  modelKey: z.string().min(1).max(100),
  provider: z.string().min(1).max(100),
  vendor: z.string().max(100).optional().nullable(),
  modelType: z.string().max(50).default(''),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).default(''),
  inputPriceCny: z.number().min(0).default(0),
  outputPriceCny: z.number().min(0).default(0),
  platformFeeRate: z.number().min(0).max(1).default(0.03),
  inputPriceText: z.string().max(50).default(''),
  outputPriceText: z.string().max(50).default(''),
  contextWindow: z.string().max(50).default(''),
  latencyText: z.string().max(50).default(''),
  successRateText: z.string().max(50).default(''),
  maxOutputText: z.string().max(50).default(''),
  rating: z.number().min(0).max(5).default(0),
  ratingCount: z.number().int().min(0).default(0),
  capabilityTags: z.array(z.string().max(50)).max(20).default([]),
  useCases: z.array(z.string().max(100)).max(20).default([]),
  modalities: z.array(z.string().max(100)).max(20).default([]),
  trainingCutoff: z.string().max(50).optional().nullable(),
  rpmLimitText: z.string().max(50).optional().nullable(),
  tpmLimitText: z.string().max(50).optional().nullable(),
  concurrencyText: z.string().max(50).optional().nullable(),
  featureSupportText: z.string().max(100).optional().nullable(),
  communityReview: z.object({
    author: z.string().max(100),
    content: z.string().max(500),
    ageLabel: z.string().max(50),
  }).optional().nullable(),
  status: z.enum(['connected', 'available', 'preview', 'offline']).default('available'),
  sortOrder: z.number().int().min(0).default(0),
})

export function registerAdminMarketRoutes(app: FastifyInstance) {
  /** 获取模型市场列表 */
  app.get('/admin/market-models', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(50),
       query: z.string().optional(),
      status: z.string().default('all'),
      provider: z.string().optional(),
      modelType: z.string().optional(),
    }).parse(req.query)
    const where: any = {}
    if (q.status !== 'all') where.status = q.status
    if (q.provider && q.provider !== 'all') where.provider = { contains: q.provider, mode: 'insensitive' }
    if (q.modelType && q.modelType !== 'all') where.modelType = { equals: q.modelType, mode: 'insensitive' }
    if (q.query) {
      where.OR = [
        { name: { contains: q.query, mode: 'insensitive' } },
        { provider: { contains: q.query, mode: 'insensitive' } },
        { description: { contains: q.query, mode: 'insensitive' } },
        { modelKey: { contains: q.query, mode: 'insensitive' } },
      ]
    }

    const [total, items] = await Promise.all([
      app.prisma.aiMarketModel.count({ where }),
      app.prisma.aiMarketModel.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])

    return {
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      items: items.map(serializeMarketModel),
    }
  })

  /** 获取单个模型详情 */
  app.get('/admin/market-models/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const item = await app.prisma.aiMarketModel.findUnique({ where: { id } })
    if (!item) throw app.httpErrors.notFound('模型不存在')
    return serializeMarketModel(item)
  })

  /** 新建模型 */
  app.post('/admin/market-models', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = MarketModelBodySchema.parse(req.body)
    try {
      const item = await app.prisma.aiMarketModel.create({
        data: {
          modelKey: body.modelKey,
          provider: body.provider,
          vendor: body.vendor ?? null,
          name: body.name,
          description: body.description ?? '',
          inputPriceText: body.inputPriceText ?? '',
          outputPriceText: body.outputPriceText ?? '',
          contextWindow: body.contextWindow ?? '',
          latencyText: body.latencyText ?? '',
          successRateText: body.successRateText ?? '',
          maxOutputText: body.maxOutputText ?? '',
          rating: body.rating ?? 0,
          ratingCount: body.ratingCount ?? 0,
          capabilityTags: (body.capabilityTags ?? []) as any,
          useCases: (body.useCases ?? []) as any,
          modalities: (body.modalities ?? []) as any,
          trainingCutoff: body.trainingCutoff ?? null,
          rpmLimitText: body.rpmLimitText ?? null,
          tpmLimitText: body.tpmLimitText ?? null,
          concurrencyText: body.concurrencyText ?? null,
          featureSupportText: body.featureSupportText ?? null,
          communityReview: (body.communityReview ?? null) as any,
          status: body.status ?? 'available',
          sortOrder: body.sortOrder ?? 0,
        },
      })
      await app.prisma.auditLog.create({ data: { actorId: req.user!.sub, entityType: 'aiMarketModel', entityId: item.id, action: 'admin.market.model.create', visibility: 'admin', payload: { modelKey: item.modelKey } as any } })
      return serializeMarketModel(item)
    } catch (e: any) {
      if (e.code === 'P2002') throw app.httpErrors.conflict(`modelKey "${body.modelKey}" 已存在`)
      throw e
    }
  })

  /** 更新模型 */
  app.put('/admin/market-models/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = MarketModelBodySchema.partial().parse(req.body)
    const existing = await app.prisma.aiMarketModel.findUnique({ where: { id } })
    if (!existing) throw app.httpErrors.notFound('模型不存在')
    try {
      const item = await app.prisma.aiMarketModel.update({
        where: { id },
        data: {
          ...(body.modelKey !== undefined && { modelKey: body.modelKey }),
          ...(body.provider !== undefined && { provider: body.provider }),
          ...(body.vendor !== undefined && { vendor: body.vendor }),
          ...(body.name !== undefined && { name: body.name }),
          ...(body.description !== undefined && { description: body.description }),
          ...(body.inputPriceText !== undefined && { inputPriceText: body.inputPriceText }),
          ...(body.outputPriceText !== undefined && { outputPriceText: body.outputPriceText }),
          ...(body.contextWindow !== undefined && { contextWindow: body.contextWindow }),
          ...(body.latencyText !== undefined && { latencyText: body.latencyText }),
          ...(body.successRateText !== undefined && { successRateText: body.successRateText }),
          ...(body.maxOutputText !== undefined && { maxOutputText: body.maxOutputText }),
          ...(body.rating !== undefined && { rating: body.rating }),
          ...(body.ratingCount !== undefined && { ratingCount: body.ratingCount }),
          ...(body.capabilityTags !== undefined && { capabilityTags: body.capabilityTags as any }),
          ...(body.useCases !== undefined && { useCases: body.useCases as any }),
          ...(body.modalities !== undefined && { modalities: body.modalities as any }),
          ...(body.trainingCutoff !== undefined && { trainingCutoff: body.trainingCutoff }),
          ...(body.rpmLimitText !== undefined && { rpmLimitText: body.rpmLimitText }),
          ...(body.tpmLimitText !== undefined && { tpmLimitText: body.tpmLimitText }),
          ...(body.concurrencyText !== undefined && { concurrencyText: body.concurrencyText }),
          ...(body.featureSupportText !== undefined && { featureSupportText: body.featureSupportText }),
          ...(body.communityReview !== undefined && { communityReview: body.communityReview as any }),
          ...(body.status !== undefined && { status: body.status }),
          ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
        },
      })
      await app.prisma.auditLog.create({ data: { actorId: req.user!.sub, entityType: 'aiMarketModel', entityId: item.id, action: 'admin.market.model.update', visibility: 'admin', payload: { modelKey: item.modelKey } as any } })
      return serializeMarketModel(item)
    } catch (e: any) {
      if (e.code === 'P2002') throw app.httpErrors.conflict('modelKey 已存在')
      throw e
    }
  })

  /** 切换上架/下架状态 */
  /** 批量调整排序 */
  app.post('/admin/market-models/reorder', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const body = z.object({ ids: z.array(z.string()).min(1).max(200) }).parse(req.body)
    await Promise.all(body.ids.map((id, index) =>
      app.prisma.aiMarketModel.updateMany({ where: { id }, data: { sortOrder: index } })
    ))
    return { ok: true }
  })

  /** 初始化默认模型数据（仅当市场为空时执行） */
  app.post('/admin/market-models/seed', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const count = await app.prisma.aiMarketModel.count()
    if (count > 0) return { ok: true, seeded: 0, message: '市场已有数据，跳过初始化' }

    const defaultModels = [
      { modelKey: 'gpt-4o', provider: 'OpenAI', vendor: 'OpenAI', name: 'gpt-4o', description: '旗舰多模态模型，支持图像理解与复杂生成。', inputPriceText: '$2.50/1M', outputPriceText: '$10.00/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '320ms', successRateText: '99.5%', maxOutputText: '4096', capabilityTags: ['视觉', '函数调用'], modalities: ['图像/文本'], trainingCutoff: '2024年4月', rpmLimitText: '500 req/min', tpmLimitText: '800K tokens', concurrencyText: '50', featureSupportText: '✓ 支持', status: 'connected', communityReview: { author: 'deeplearner_zh', content: '多模态能力很强，处理图文混合任务效果出色，就是价格偏高。', ageLabel: '2天前' }, sortOrder: 0 },
      { modelKey: 'gpt-4o-mini', provider: 'OpenAI', vendor: 'OpenAI', name: 'gpt-4o-mini', description: '轻量高效，适合高频低成本场景。', inputPriceText: '$0.15/1M', outputPriceText: '$0.60/1M', rating: 4.5, ratingCount: 128000, contextWindow: '128K', latencyText: '190ms', successRateText: '98.9%', maxOutputText: '4096', capabilityTags: ['轻量'], status: 'available', sortOrder: 1 },
      { modelKey: 'o1', provider: 'OpenAI', vendor: 'OpenAI', name: 'o1', description: '思考增强型模型，数学/科学/代码复杂问题首选。', inputPriceText: '$15.00/1M', outputPriceText: '$60.00/1M', rating: 4.9, ratingCount: 200000, contextWindow: '200K', latencyText: '680ms', successRateText: '99.1%', maxOutputText: '8192', capabilityTags: ['推理'], status: 'available', sortOrder: 2 },
      { modelKey: 'claude-3-5-sonnet', provider: 'Anthropic', vendor: 'Anthropic', name: 'claude-3-5-sonnet', description: '代码能力顶尖，长文档理解与安全性俱佳。', inputPriceText: '$3.00/1M', outputPriceText: '$15.00/1M', rating: 4.9, ratingCount: 200000, contextWindow: '200K', latencyText: '430ms', successRateText: '99.3%', maxOutputText: '8192', capabilityTags: ['代码', '长文'], status: 'available', sortOrder: 3 },
      { modelKey: 'deepseek-v3', provider: 'DeepSeek', vendor: 'DeepSeek', name: 'DeepSeek-V3', description: '国产旗舰，中文理解极强，性价比出色。', inputPriceText: '$0.27/1M', outputPriceText: '$1.10/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '280ms', successRateText: '99.2%', maxOutputText: '4096', capabilityTags: ['中文优化', '超低价'], status: 'connected', sortOrder: 4 },
      { modelKey: 'deepseek-r1', provider: 'DeepSeek', vendor: 'DeepSeek', name: 'DeepSeek-R1', description: '开源推理模型，数学竞赛级别能力突出。', inputPriceText: '$0.55/1M', outputPriceText: '$2.19/1M', rating: 4.8, ratingCount: 128000, contextWindow: '128K', latencyText: '540ms', successRateText: '98.8%', maxOutputText: '8192', capabilityTags: ['推理'], status: 'available', sortOrder: 5 },
      { modelKey: 'gemini-2-0-flash', provider: 'Google', vendor: 'Google', name: 'gemini-2.0-flash', description: '超快多模态模型，适合轻量交互场景。', inputPriceText: '$0.10/1M', outputPriceText: '$0.40/1M', rating: 4.7, ratingCount: 86000, contextWindow: '1M', latencyText: '180ms', successRateText: '98.7%', maxOutputText: '4096', capabilityTags: ['视觉', '多模态'], status: 'available', sortOrder: 6 },
      { modelKey: 'qwen2-5-72b', provider: 'Qwen', vendor: '通义千问', name: 'qwen2.5-72b', description: '中文理解与代码生成均衡，企业落地友好，可灵活私有化。', inputPriceText: '$0.60/1M', outputPriceText: '$2.40/1M', rating: 4.8, ratingCount: 92000, contextWindow: '128K', latencyText: '260ms', successRateText: '99.0%', maxOutputText: '8192', capabilityTags: ['中文', '代码'], status: 'available', communityReview: { author: 'enterprise_dev', content: '中文理解和生成质量很高，数学也不错，开源可本地部署，企业首选。', ageLabel: '1周前' }, sortOrder: 7 },
    ]

    let seeded = 0
    for (const m of defaultModels) {
      await app.prisma.aiMarketModel.upsert({
        where: { modelKey: m.modelKey },
        create: { ...m, capabilityTags: m.capabilityTags as any, useCases: [] as any, modalities: (m.modalities || []) as any, communityReview: (m.communityReview || null) as any },
        update: {},
      })
      seeded++
    }

    return { ok: true, seeded, message: `已初始化 ${seeded} 个默认模型` }
  })

  app.post('/admin/market-models/:id/toggle-status', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const body = z.object({ status: z.enum(['connected', 'available', 'preview', 'offline']) }).parse(req.body)
    const existing = await app.prisma.aiMarketModel.findUnique({ where: { id } })
    if (!existing) throw app.httpErrors.notFound('模型不存在')
    const item = await app.prisma.aiMarketModel.update({ where: { id }, data: { status: body.status } })
    await app.prisma.auditLog.create({ data: { actorId: req.user!.sub, entityType: 'aiMarketModel', entityId: item.id, action: `admin.market.model.${body.status}`, visibility: 'admin', payload: { modelKey: item.modelKey } as any } })
    return serializeMarketModel(item)
  })

  /** 删除模型 */
  app.delete('/admin/market-models/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { id } = req.params as { id: string }
    const existing = await app.prisma.aiMarketModel.findUnique({ where: { id } })
    if (!existing) throw app.httpErrors.notFound('模型不存在')
    await app.prisma.aiMarketModel.delete({ where: { id } })
    await app.prisma.auditLog.create({ data: { actorId: req.user!.sub, entityType: 'aiMarketModel', entityId: id, action: 'admin.market.model.delete', visibility: 'admin', payload: { modelKey: existing.modelKey } as any } })
    return { ok: true }
  })

  // ===== 内容审核模块 =====

  /** 获取统一待审核队列（帖子、视频、专栏、服务、Idea、模型、数据集、Skill、MCP、工具） */
  app.get('/admin/review/queue', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const q = req.query as { type?: string; status?: string; page?: string; limit?: string; keyword?: string }
    const page = parseInt(q.page || '1')
    const limit = Math.min(parseInt(q.limit || '20'), 100)
    const skip = (page - 1) * limit
    const status = q.status || 'pending'
    const keyword = q.keyword?.trim()

    // 对于没有 reviewStatus 字段的资源（Model/Dataset/Skill/MCP/Tool），通过 SearchProjection 表判断审核状态
    // pending = 没有对应的 SearchProjection 记录
    // approved = 有对应的 SearchProjection 记录
    // 这些资源不支持 suggested/rejected 状态

    const results: any[] = []
    const countPromises: Promise<number>[] = []

    // 帖子（排除公告）
    if (!q.type || q.type === 'post') {
      const where: any = { reviewStatus: status, deletedAt: null, type: { not: 'ANNOUNCEMENT' } }
      if (keyword) where.OR = [{ title: { contains: keyword, mode: 'insensitive' } }, { excerpt: { contains: keyword, mode: 'insensitive' } }]
      const posts = await app.prisma.post.findMany({
        where, orderBy: { createdAt: 'desc' }, take: limit, skip,
        select: {
          id: true, title: true, excerpt: true, cover: true, type: true,
          reviewStatus: true, reviewNote: true, publishedWithSuggestion: true,
          createdAt: true, updatedAt: true, tags: true,
          author: { select: { id: true, username: true, nickname: true, avatar: true } },
        },
      })
      posts.forEach(p => results.push({ ...p, contentType: 'post', previewUrl: `/post/${p.id}` }))
    }

    // 视频
    if (!q.type || q.type === 'video') {
      const where: any = { reviewStatus: status }
      if (keyword) where.title = { contains: keyword, mode: 'insensitive' }
      const videos = await app.prisma.video.findMany({
        where, orderBy: { createdAt: 'desc' }, take: limit, skip,
        select: {
          id: true, title: true, description: true, cover: true,
          reviewStatus: true, reviewNote: true, publishedWithSuggestion: true,
          createdAt: true, updatedAt: true, tags: true, duration: true,
          author: { select: { id: true, username: true, nickname: true, avatar: true } },
        },
      })
      videos.forEach(v => results.push({ ...v, contentType: 'video', previewUrl: `/video/${v.id}` }))
    }

    // 专栏
    if (!q.type || q.type === 'column') {
      const where: any = { reviewStatus: status }
      if (keyword) where.title = { contains: keyword, mode: 'insensitive' }
      const columns = await app.prisma.column.findMany({
        where, orderBy: { createdAt: 'desc' }, take: limit, skip,
        select: {
          id: true, title: true, description: true, cover: true,
          reviewStatus: true, reviewNote: true, publishedWithSuggestion: true,
          createdAt: true, updatedAt: true, pricing: true,
          author: { select: { id: true, username: true, nickname: true, avatar: true } },
        },
      })
      columns.forEach(c => results.push({ ...c, contentType: 'column', previewUrl: `/plaza/columns/${c.id}` }))
    }

    // 服务
    if (!q.type || q.type === 'service') {
      const where: any = { reviewStatus: status }
      if (keyword) where.title = { contains: keyword, mode: 'insensitive' }
      const services = await app.prisma.service.findMany({
        where, orderBy: { createdAt: 'desc' }, take: limit, skip,
        select: {
          id: true, title: true, description: true, cover: true,
          reviewStatus: true, reviewNote: true, publishedWithSuggestion: true,
          createdAt: true, updatedAt: true, tags: true, category: true, price: true,
          author: { select: { id: true, username: true, nickname: true, avatar: true } },
        },
      })
      services.forEach(s => results.push({ ...s, contentType: 'service', previewUrl: `/plaza/services/${s.id}` }))
    }

    // Idea
    if (!q.type || q.type === 'idea') {
      const where: any = { reviewStatus: status }
      if (keyword) where.OR = [{ name: { contains: keyword, mode: 'insensitive' } }, { description: { contains: keyword, mode: 'insensitive' } }]
      const ideas = await app.prisma.idea.findMany({
        where, orderBy: { createdAt: 'desc' }, take: limit, skip,
        select: {
          id: true, name: true, slug: true, description: true, cover: true, category: true,
          reviewStatus: true, reviewNote: true, publishedWithSuggestion: true,
          createdAt: true, updatedAt: true, tags: true,
          author: { select: { id: true, username: true, nickname: true, avatar: true } },
        },
      })
      ideas.forEach(i => results.push({ ...i, title: i.name, contentType: 'idea', previewUrl: `/ideas/${i.slug}` }))
    }

    // 模型（通过 SearchProjection.visibility 判断审核状态）
    if (!q.type || q.type === 'model') {
      if (status === 'pending') {
        // 查找 visibility=PRIVATE 的 SearchProjection（即已提交待审核）
        const pendingProjections = await app.prisma.searchProjection.findMany({
          where: { sourceType: 'model', visibility: 'PRIVATE', ...(keyword ? { title: { contains: keyword, mode: 'insensitive' } } : {}) },
          orderBy: { createdAt: 'desc' }, take: limit, skip,
          select: { sourceId: true, title: true, excerpt: true, tags: true, createdAt: true, updatedAt: true, ownerId: true },
        })
        for (const p of pendingProjections) {
          const model = await app.prisma.model.findUnique({ where: { id: p.sourceId }, select: { author: { select: { id: true, username: true, nickname: true, avatar: true } }, description: true } })
          results.push({
            id: p.sourceId, title: p.title, excerpt: p.excerpt || model?.description?.slice(0, 200), tags: p.tags,
            contentType: 'model', reviewStatus: 'pending', reviewNote: null, publishedWithSuggestion: false,
            createdAt: p.createdAt, updatedAt: p.updatedAt,
            previewUrl: `/plaza/models/${p.sourceId}`,
            author: model?.author || { id: p.ownerId || '', username: 'unknown', nickname: null, avatar: null },
          })
        }
      } else if (status === 'approved') {
        const projections = await app.prisma.searchProjection.findMany({
          where: { sourceType: 'model', visibility: 'PUBLIC', ...(keyword ? { title: { contains: keyword, mode: 'insensitive' } } : {}) },
          orderBy: { updatedAt: 'desc' }, take: limit, skip,
          select: { sourceId: true, title: true, excerpt: true, tags: true, createdAt: true, updatedAt: true, ownerId: true },
        })
        for (const p of projections) {
          const model = await app.prisma.model.findUnique({ where: { id: p.sourceId }, select: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
          results.push({
            id: p.sourceId, title: p.title, excerpt: p.excerpt, tags: p.tags,
            contentType: 'model', reviewStatus: 'approved', reviewNote: null, publishedWithSuggestion: false,
            createdAt: p.createdAt, updatedAt: p.updatedAt,
            previewUrl: `/plaza/models/${p.sourceId}`,
            author: model?.author || { id: p.ownerId || '', username: 'unknown', nickname: null, avatar: null },
          })
        }
      }
    }

    // 数据集（通过 SearchProjection 判断审核状态）
    if (!q.type || q.type === 'dataset') {
      if (status === 'pending') {
        const allDatasets = await app.prisma.dataset.findMany({
          where: keyword ? { OR: [{ name: { contains: keyword, mode: 'insensitive' } }, { description: { contains: keyword, mode: 'insensitive' } }] } : undefined,
          orderBy: { createdAt: 'desc' }, take: limit * 2, skip,
          select: { id: true, name: true, description: true, tags: true, createdAt: true, updatedAt: true, author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        })
        const projectedIds = allDatasets.length > 0
          ? (await app.prisma.searchProjection.findMany({ where: { sourceType: 'dataset', sourceId: { in: allDatasets.map(d => d.id) }, visibility: 'PRIVATE' }, select: { sourceId: true } })).map(p => p.sourceId)
          : []
        const pendingDatasets = allDatasets.filter(d => projectedIds.includes(d.id))
        pendingDatasets.slice(0, limit).forEach(d => results.push({
          ...d, title: d.name, contentType: 'dataset',
          reviewStatus: 'pending', reviewNote: null, publishedWithSuggestion: false,
          previewUrl: `/plaza/datasets/${d.id}`,
          author: d.author,
        }))
      } else if (status === 'approved') {
        const projections = await app.prisma.searchProjection.findMany({
          where: { sourceType: 'dataset', ...(keyword ? { title: { contains: keyword, mode: 'insensitive' } } : {}) },
          orderBy: { updatedAt: 'desc' }, take: limit, skip,
          select: { sourceId: true, title: true, excerpt: true, tags: true, createdAt: true, updatedAt: true, ownerId: true },
        })
        for (const p of projections) {
          const dataset = await app.prisma.dataset.findUnique({ where: { id: p.sourceId }, select: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
          results.push({
            id: p.sourceId, title: p.title, excerpt: p.excerpt, tags: p.tags,
            contentType: 'dataset', reviewStatus: 'approved', reviewNote: null, publishedWithSuggestion: false,
            createdAt: p.createdAt, updatedAt: p.updatedAt,
            previewUrl: `/plaza/datasets/${p.sourceId}`,
            author: dataset?.author || { id: p.ownerId || '', username: 'unknown', nickname: null, avatar: null },
          })
        }
      }
    }

    // Skill（通过 SearchProjection 判断审核状态）
    if (!q.type || q.type === 'skill') {
      if (status === 'pending') {
        const allSkills = await app.prisma.skill.findMany({
          where: keyword ? { OR: [{ name: { contains: keyword, mode: 'insensitive' } }, { description: { contains: keyword, mode: 'insensitive' } }] } : undefined,
          orderBy: { createdAt: 'desc' }, take: limit * 2, skip,
          select: { id: true, name: true, description: true, category: true, tags: true, createdAt: true, updatedAt: true, author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        })
        const projectedIds = allSkills.length > 0
          ? (await app.prisma.searchProjection.findMany({ where: { sourceType: 'skill', sourceId: { in: allSkills.map(s => s.id) }, visibility: 'PRIVATE' }, select: { sourceId: true } })).map(p => p.sourceId)
          : []
        const pendingSkills = allSkills.filter(s => projectedIds.includes(s.id))
        pendingSkills.slice(0, limit).forEach(s => results.push({
          ...s, title: s.name, contentType: 'skill',
          reviewStatus: 'pending', reviewNote: null, publishedWithSuggestion: false,
          previewUrl: `/plaza/skills/${s.id}`,
          author: s.author,
        }))
      } else if (status === 'approved') {
        const projections = await app.prisma.searchProjection.findMany({
          where: { sourceType: 'skill', ...(keyword ? { title: { contains: keyword, mode: 'insensitive' } } : {}) },
          orderBy: { updatedAt: 'desc' }, take: limit, skip,
          select: { sourceId: true, title: true, excerpt: true, tags: true, createdAt: true, updatedAt: true, ownerId: true },
        })
        for (const p of projections) {
          const skill = await app.prisma.skill.findUnique({ where: { id: p.sourceId }, select: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
          results.push({
            id: p.sourceId, title: p.title, excerpt: p.excerpt, tags: p.tags,
            contentType: 'skill', reviewStatus: 'approved', reviewNote: null, publishedWithSuggestion: false,
            createdAt: p.createdAt, updatedAt: p.updatedAt,
            previewUrl: `/plaza/skills/${p.sourceId}`,
            author: skill?.author || { id: p.ownerId || '', username: 'unknown', nickname: null, avatar: null },
          })
        }
      }
    }

    // MCP（通过 SearchProjection 判断审核状态）
    if (!q.type || q.type === 'mcp') {
      if (status === 'pending') {
        const allMcps = await app.prisma.mcpServer.findMany({
          where: keyword ? { OR: [{ name: { contains: keyword, mode: 'insensitive' } }, { description: { contains: keyword, mode: 'insensitive' } }] } : undefined,
          orderBy: { createdAt: 'desc' }, take: limit * 2, skip,
          select: { id: true, name: true, description: true, tags: true, createdAt: true, updatedAt: true, author: { select: { id: true, username: true, nickname: true, avatar: true } } },
        })
        const projectedIds = allMcps.length > 0
          ? (await app.prisma.searchProjection.findMany({ where: { sourceType: 'mcp', sourceId: { in: allMcps.map(m => m.id) }, visibility: 'PRIVATE' }, select: { sourceId: true } })).map(p => p.sourceId)
          : []
        const pendingMcps = allMcps.filter(m => projectedIds.includes(m.id))
        pendingMcps.slice(0, limit).forEach(m => results.push({
          ...m, title: m.name, contentType: 'mcp',
          reviewStatus: 'pending', reviewNote: null, publishedWithSuggestion: false,
          previewUrl: `/plaza/mcp/${m.id}`,
          author: m.author,
        }))
      } else if (status === 'approved') {
        const projections = await app.prisma.searchProjection.findMany({
          where: { sourceType: 'mcp', ...(keyword ? { title: { contains: keyword, mode: 'insensitive' } } : {}) },
          orderBy: { updatedAt: 'desc' }, take: limit, skip,
          select: { sourceId: true, title: true, excerpt: true, tags: true, createdAt: true, updatedAt: true, ownerId: true },
        })
        for (const p of projections) {
          const mcp = await app.prisma.mcpServer.findUnique({ where: { id: p.sourceId }, select: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
          results.push({
            id: p.sourceId, title: p.title, excerpt: p.excerpt, tags: p.tags,
            contentType: 'mcp', reviewStatus: 'approved', reviewNote: null, publishedWithSuggestion: false,
            createdAt: p.createdAt, updatedAt: p.updatedAt,
            previewUrl: `/plaza/mcp/${p.sourceId}`,
            author: mcp?.author || { id: p.ownerId || '', username: 'unknown', nickname: null, avatar: null },
          })
        }
      }
    }

    // 工具（通过 status 字段判断审核状态）
    if (!q.type || q.type === 'tool') {
      const toolStatusMap: Record<string, string> = { pending: 'pending', approved: 'published', rejected: 'rejected' }
      const toolStatus = toolStatusMap[status]
      if (toolStatus) {
        const where: any = { status: toolStatus }
        if (keyword) where.OR = [{ name: { contains: keyword, mode: 'insensitive' } }, { description: { contains: keyword, mode: 'insensitive' } }]
        const tools = await app.prisma.tool.findMany({
          where, orderBy: { createdAt: 'desc' }, take: limit, skip,
          select: {
            id: true, name: true, slug: true, tagline: true, description: true, cover: true, icon: true,
            category: true, tags: true, status: true, createdAt: true, updatedAt: true,
            author: { select: { id: true, username: true, nickname: true, avatar: true } },
          },
        })
        tools.forEach(t => results.push({
          ...t, title: t.name, contentType: 'tool',
          reviewStatus: t.status === 'published' ? 'approved' : t.status === 'rejected' ? 'rejected' : 'pending',
          reviewNote: null, publishedWithSuggestion: false,
          previewUrl: `/tools/${t.slug}`,
          author: t.author || { id: '', username: 'unknown', nickname: null, avatar: null },
        }))
      }
    }

    // 按时间倒序排列
    results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

    // 统计各类型待审核数量
    const [pendingPosts, pendingVideos, pendingColumns, pendingServices, pendingIdeas, pendingTools] = await Promise.all([
      app.prisma.post.count({ where: { reviewStatus: 'pending', deletedAt: null, type: { not: 'ANNOUNCEMENT' } } }),
      app.prisma.video.count({ where: { reviewStatus: 'pending' } }),
      app.prisma.column.count({ where: { reviewStatus: 'pending' } }),
      app.prisma.service.count({ where: { reviewStatus: 'pending' } }),
      app.prisma.idea.count({ where: { reviewStatus: 'pending' } }),
      app.prisma.tool.count({ where: { status: 'pending' } }),
    ])

    // 统计通过 SearchProjection 管理的资源待审核数量
    const [pendingModels, pendingDatasets, pendingSkills, pendingMcps] = await Promise.all([
      app.prisma.searchProjection.count({ where: { sourceType: 'model', visibility: 'PRIVATE' } }),
      app.prisma.searchProjection.count({ where: { sourceType: 'dataset', visibility: 'PRIVATE' } }),
      app.prisma.searchProjection.count({ where: { sourceType: 'skill', visibility: 'PRIVATE' } }),
      app.prisma.searchProjection.count({ where: { sourceType: 'mcp', visibility: 'PRIVATE' } }),
    ])

    const totalPending = pendingPosts + pendingVideos + pendingColumns + pendingServices + pendingIdeas + pendingTools + pendingModels + pendingDatasets + pendingSkills + pendingMcps

    return {
      items: results.slice(0, limit),
      total: results.length,
      page,
      pageSize: limit,
      hasMore: results.length >= limit,
      stats: {
        post: pendingPosts,
        video: pendingVideos,
        column: pendingColumns,
        service: pendingServices,
        idea: pendingIdeas,
        model: pendingModels,
        dataset: pendingDatasets,
        skill: pendingSkills,
        mcp: pendingMcps,
        tool: pendingTools,
        total: totalPending,
      },
    }
  })

  /** 审核预览 — 获取待审核内容的完整详情 */
  app.get('/admin/review/preview/:contentType/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { contentType, id } = req.params as { contentType: string; id: string }
    switch (contentType) {
      case 'post': {
        const post = await app.prisma.post.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!post) throw app.httpErrors.notFound()
        return { contentType, id, title: post.title, contentMarkdown: post.contentMarkdown, cover: post.cover, tags: post.tags, excerpt: post.excerpt, author: post.author, createdAt: post.createdAt, updatedAt: post.updatedAt }
      }
      case 'video': {
        const video = await app.prisma.video.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!video) throw app.httpErrors.notFound()
        return { contentType, id, title: video.title, description: video.description, cover: video.cover, playUrl: video.playUrl, duration: video.duration, tags: video.tags, author: video.author, createdAt: video.createdAt, updatedAt: video.updatedAt }
      }
      case 'column': {
        const col = await app.prisma.column.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!col) throw app.httpErrors.notFound()
        return { contentType, id, title: col.title, description: col.description, cover: col.cover, pricing: col.pricing, price: Number(col.price), frequency: col.frequency, author: col.author, createdAt: col.createdAt, updatedAt: col.updatedAt }
      }
      case 'service': {
        const svc = await app.prisma.service.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!svc) throw app.httpErrors.notFound()
        return { contentType, id, title: svc.title, description: svc.description, cover: svc.cover, category: svc.category, price: Number(svc.price), tags: svc.tags, author: svc.author, createdAt: svc.createdAt, updatedAt: svc.updatedAt }
      }
      case 'idea': {
        const idea = await app.prisma.idea.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!idea) throw app.httpErrors.notFound()
        return { contentType, id, title: idea.name, description: idea.description, cover: idea.cover, icon: idea.icon, tagline: idea.tagline, category: idea.category, tags: idea.tags, sdk: idea.sdk, embedUrl: idea.embedUrl, repoUrl: idea.repoUrl, introHeading: idea.introHeading, introParagraphs: idea.introParagraphs, features: idea.features, usageSections: idea.usageSections, author: idea.author, createdAt: idea.createdAt, updatedAt: idea.updatedAt }
      }
      case 'model': {
        const model = await app.prisma.model.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!model) throw app.httpErrors.notFound()
        return { contentType, id, title: model.displayName || model.name, name: model.name, description: model.description, parameters: model.parameters, context: model.context, license: model.license, modality: model.modality, repoUrl: model.repoUrl, tags: model.tags, files: model.files, benchmarks: model.benchmarks, author: model.author, createdAt: model.createdAt, updatedAt: model.updatedAt }
      }
      case 'dataset': {
        const ds = await app.prisma.dataset.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!ds) throw app.httpErrors.notFound()
        return { contentType, id, title: ds.name, description: ds.description, size: ds.size, rows: ds.rows, format: ds.format, license: ds.license, url: ds.url, tags: ds.tags, author: ds.author, createdAt: ds.createdAt, updatedAt: ds.updatedAt }
      }
      case 'skill': {
        const skill = await app.prisma.skill.findUnique({ where: { id }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!skill) throw app.httpErrors.notFound()
        return { contentType, id, title: skill.name, description: skill.description, category: skill.category, tags: skill.tags, prompt: skill.prompt, examples: skill.examples, author: skill.author, createdAt: skill.createdAt, updatedAt: skill.updatedAt }
      }
      case 'mcp': {
        const mcp = await app.prisma.mcpServer.findFirst({ where: { OR: [{ id }, { slug: id }] }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!mcp) throw app.httpErrors.notFound()
        return { contentType, id, title: mcp.name, slug: mcp.slug, description: mcp.description, url: mcp.url, capabilities: mcp.capabilities, tags: mcp.tags, author: mcp.author, createdAt: mcp.createdAt, updatedAt: mcp.updatedAt }
      }
      case 'tool': {
        const tool = await app.prisma.tool.findFirst({ where: { OR: [{ id }, { slug: id }] }, include: { author: { select: { id: true, username: true, nickname: true, avatar: true } } } })
        if (!tool) throw app.httpErrors.notFound()
        return { contentType, id, title: tool.name, slug: tool.slug, tagline: tool.tagline, description: tool.description, category: tool.category, pricing: tool.pricing, url: tool.url, cover: tool.cover, icon: tool.icon, tags: tool.tags, introHeading: tool.introHeading, introParagraphs: tool.introParagraphs, features: tool.features, featureBullets: tool.featureBullets, usageSections: tool.usageSections, codeExample: tool.codeExample, faqItems: tool.faqItems, author: tool.author, createdAt: tool.createdAt, updatedAt: tool.updatedAt }
      }
      default:
        throw app.httpErrors.badRequest(`不支持的内容类型: ${contentType}`)
    }
  })

  /** 审核操作（approve / suggest / reject） */
  app.post('/admin/review/:contentType/:id', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { contentType, id } = req.params as { contentType: string; id: string }
    const body = z.object({
      action: z.enum(['approve', 'suggest', 'reject']),
      note: z.string().optional(),
    }).parse(req.body)

    const actorId = req.user!.sub
    let authorId = ''
    let title = ''

    if (contentType === 'post') {
      const post = await app.prisma.post.findUnique({ where: { id } })
      if (!post) throw app.httpErrors.notFound('内容不存在')
      authorId = post.authorId; title = post.title
      const newStatus = body.action === 'approve' ? 'approved' : body.action === 'suggest' ? 'suggested' : 'rejected'
      await app.prisma.post.update({ where: { id }, data: { reviewStatus: newStatus, reviewNote: body.note || null, publishedAt: body.action === 'approve' ? new Date() : undefined } })
    } else if (contentType === 'video') {
      const video = await app.prisma.video.findUnique({ where: { id } })
      if (!video) throw app.httpErrors.notFound('内容不存在')
      authorId = video.authorId; title = video.title
      const newStatus = body.action === 'approve' ? 'approved' : body.action === 'suggest' ? 'suggested' : 'rejected'
      await app.prisma.video.update({ where: { id }, data: { reviewStatus: newStatus, reviewNote: body.note || null, publishedAt: body.action === 'approve' ? new Date() : undefined } })
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'video', sourceId: id } }, create: { sourceType: 'video', sourceId: id, ownerId: video.authorId, title: video.title, excerpt: video.description?.slice(0, 200) ?? null, tags: video.tags, visibility: 'PUBLIC' }, update: { title: video.title, excerpt: video.description?.slice(0, 200) ?? null, tags: video.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.updateMany({ where: { sourceType: 'video', sourceId: id }, data: { visibility: 'PRIVATE' } })
      }
    } else if (contentType === 'column') {
      const column = await app.prisma.column.findUnique({ where: { id } })
      if (!column) throw app.httpErrors.notFound('内容不存在')
      authorId = column.authorId; title = column.title
      const newStatus = body.action === 'approve' ? 'approved' : body.action === 'suggest' ? 'suggested' : 'rejected'
      await app.prisma.column.update({ where: { id }, data: { reviewStatus: newStatus, reviewNote: body.note || null } })
    } else if (contentType === 'service') {
      const service = await app.prisma.service.findUnique({ where: { id } })
      if (!service) throw app.httpErrors.notFound('内容不存在')
      authorId = service.authorId; title = service.title
      const newStatus = body.action === 'approve' ? 'approved' : body.action === 'suggest' ? 'suggested' : 'rejected'
      await app.prisma.service.update({ where: { id }, data: { reviewStatus: newStatus, reviewNote: body.note || null, status: body.action === 'approve' ? 'ACTIVE' : body.action === 'reject' ? 'REJECTED' : undefined } as any })
    } else if (contentType === 'idea') {
      const idea = await app.prisma.idea.findUnique({ where: { id } })
      if (!idea) throw app.httpErrors.notFound('内容不存在')
      authorId = idea.authorId; title = idea.name
      const newStatus = body.action === 'approve' ? 'approved' : body.action === 'suggest' ? 'suggested' : 'rejected'
      await app.prisma.idea.update({ where: { id }, data: { reviewStatus: newStatus, reviewNote: body.note || null, publishedAt: body.action === 'approve' ? new Date() : undefined } })
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'idea', sourceId: id } }, create: { sourceType: 'idea', sourceId: id, ownerId: idea.authorId, title: idea.name, excerpt: (idea.tagline || idea.description)?.slice(0, 200) ?? null, tags: idea.tags, visibility: 'PUBLIC' }, update: { title: idea.name, excerpt: (idea.tagline || idea.description)?.slice(0, 200) ?? null, tags: idea.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.updateMany({ where: { sourceType: 'idea', sourceId: id }, data: { visibility: 'PRIVATE' } })
      }
    } else if (contentType === 'model') {
      const model = await app.prisma.model.findUnique({ where: { id } })
      if (!model) throw app.httpErrors.notFound('内容不存在')
      authorId = model.authorId; title = model.displayName || model.name
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'model', sourceId: id } }, create: { sourceType: 'model', sourceId: id, ownerId: model.authorId, title: model.displayName || model.name, excerpt: model.description?.slice(0, 200), tags: model.tags, visibility: 'PUBLIC' }, update: { title: model.displayName || model.name, excerpt: model.description?.slice(0, 200), tags: model.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.deleteMany({ where: { sourceType: 'model', sourceId: id } })
      }
    } else if (contentType === 'dataset') {
      const dataset = await app.prisma.dataset.findUnique({ where: { id } })
      if (!dataset) throw app.httpErrors.notFound('内容不存在')
      authorId = dataset.authorId; title = dataset.name
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'dataset', sourceId: id } }, create: { sourceType: 'dataset', sourceId: id, ownerId: dataset.authorId, title: dataset.name, excerpt: dataset.description?.slice(0, 200), tags: dataset.tags, visibility: 'PUBLIC' }, update: { title: dataset.name, excerpt: dataset.description?.slice(0, 200), tags: dataset.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.deleteMany({ where: { sourceType: 'dataset', sourceId: id } })
      }
    } else if (contentType === 'skill') {
      const skill = await app.prisma.skill.findUnique({ where: { id } })
      if (!skill) throw app.httpErrors.notFound('内容不存在')
      authorId = skill.authorId; title = skill.name
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'skill', sourceId: id } }, create: { sourceType: 'skill', sourceId: id, ownerId: skill.authorId, title: skill.name, excerpt: skill.description?.slice(0, 200), tags: skill.tags, visibility: 'PUBLIC' }, update: { title: skill.name, excerpt: skill.description?.slice(0, 200), tags: skill.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.deleteMany({ where: { sourceType: 'skill', sourceId: id } })
      }
    } else if (contentType === 'mcp') {
      const mcp = await app.prisma.mcpServer.findUnique({ where: { id } })
      if (!mcp) throw app.httpErrors.notFound('内容不存在')
      authorId = mcp.authorId; title = mcp.name
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'mcp', sourceId: id } }, create: { sourceType: 'mcp', sourceId: id, ownerId: mcp.authorId, title: mcp.name, excerpt: mcp.description?.slice(0, 200), tags: mcp.tags, visibility: 'PUBLIC' }, update: { title: mcp.name, excerpt: mcp.description?.slice(0, 200), tags: mcp.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.deleteMany({ where: { sourceType: 'mcp', sourceId: id } })
      }
    } else if (contentType === 'tool') {
      const tool = await app.prisma.tool.findUnique({ where: { id } })
      if (!tool) throw app.httpErrors.notFound('内容不存在')
      authorId = tool.authorId || ''; title = tool.name
      const newToolStatus = body.action === 'approve' ? 'published' : body.action === 'reject' ? 'rejected' : 'pending'
      await app.prisma.tool.update({ where: { id }, data: { status: newToolStatus } })
      if (body.action === 'approve') {
        await app.prisma.searchProjection.upsert({ where: { sourceType_sourceId: { sourceType: 'tool', sourceId: id } }, create: { sourceType: 'tool', sourceId: id, ownerId: tool.authorId, title: tool.name, excerpt: tool.description?.slice(0, 200), tags: tool.tags, visibility: 'PUBLIC' }, update: { title: tool.name, excerpt: tool.description?.slice(0, 200), tags: tool.tags, visibility: 'PUBLIC' } })
      } else if (body.action === 'reject') {
        await app.prisma.searchProjection.deleteMany({ where: { sourceType: 'tool', sourceId: id } })
      }
    } else {
      throw app.httpErrors.badRequest('不支持的内容类型')
    }

    // 发送通知给作者
    const notifTitle = body.action === 'approve' ? '内容审核通过 ✅' : body.action === 'suggest' ? '内容审核建议 💡' : '内容审核未通过 ❌'
    const notifBody = body.action === 'approve'
      ? `您的内容「${title}」已通过审核，现已公开发布。`
      : body.action === 'suggest'
      ? `您的内容「${title}」有审核建议：${body.note || ''}。您可以选择直接发布或修改后重新提交。`
      : `您的内容「${title}」未通过审核。原因：${body.note || '未说明'}。`
    await notifyUser(app, authorId, notifTitle, notifBody, `/${contentType}/${id}`, { contentType, contentId: id, action: body.action, note: body.note } as any)

    await app.prisma.auditLog.create({ data: { actorId, entityType: contentType, entityId: id, action: `admin.review.${body.action}`, visibility: 'admin', payload: { title, note: body.note } as any } })

    // 实时同步：广播审核事件，通知社区前端刷新
    await publishGlobalRealtimeEvent({
      type: 'content.reviewed',
      contentType,
      contentId: id,
      action: body.action,
      title,
      ts: Date.now(),
    })

    return { ok: true, action: body.action }
  })

  /** 用户忽略建议直接发布 */
  app.post('/admin/review/:contentType/:id/publish-with-suggestion', { preHandler: app.authenticate }, async (req) => {
    requireAdmin(app, req.user)
    const { contentType, id } = req.params as { contentType: string; id: string }
    if (contentType === 'post') {
      await app.prisma.post.update({ where: { id }, data: { publishedWithSuggestion: true, reviewStatus: 'approved', publishedAt: new Date() } })
    } else if (contentType === 'video') {
      await app.prisma.video.update({ where: { id }, data: { publishedWithSuggestion: true, reviewStatus: 'approved', publishedAt: new Date() } })
    } else if (contentType === 'column') {
      await app.prisma.column.update({ where: { id }, data: { publishedWithSuggestion: true, reviewStatus: 'approved' } })
    } else if (contentType === 'service') {
      await app.prisma.service.update({ where: { id }, data: { publishedWithSuggestion: true, reviewStatus: 'approved', status: 'ACTIVE' } as any })
    } else if (contentType === 'idea') {
      await app.prisma.idea.update({ where: { id }, data: { publishedWithSuggestion: true, reviewStatus: 'approved', publishedAt: new Date() } })
    }
    return { ok: true }
  })

}
