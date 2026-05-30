/**
 * 笔记路由模块
 * 模块职责：个人笔记/目录/附件/历史版本的全套 CRUD 与发布为帖子
 * 主要端点分类：
 *   - 目录：/note-folders 及 /reorder
 *   - 笔记：/notes、/notes/:id、/notes/reorder、/notes/:id/publish
 *   - 附件：/notes/:id/attachments
 *   - 版本：/notes/:id/revisions
 * 涉及表/服务：Note、NoteFolder、NoteRevision、NoteAttachment、NotePublishLink、Upload
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { publishNoteEvent } from '../services/note-events.js'
import { publishTrackEvent } from '../services/community-events.js'

const NoteBody = z.object({
  title: z.string().max(240).default('未命名笔记'),
  contentMarkdown: z.string().default(''),
  tags: z.array(z.string()).default([]),
  isPublic: z.boolean().default(false),
  pinned: z.boolean().default(false),
  folderId: z.string().nullable().optional(),
  orderIndex: z.number().int().min(0).max(100000).optional(),
  // Optimistic concurrency control: client passes the updatedAt it last saw.
  // If the server's current value differs, we return 409 to surface the conflict.
  expectedUpdatedAt: z.string().datetime().optional(),
  // Optional metadata for revision attribution
  revisionReason: z.enum(['manual', 'autosave', 'ai-inline']).optional()
})

// Snapshot heuristics
const REVISION_MIN_DIFF = 32           // chars: ignore typo-level edits
const REVISION_MIN_INTERVAL_MS = 60_000 // throttle: at most 1 autosave snapshot/min
const REVISION_KEEP_PER_NOTE = 50      // hard cap on history depth

const FolderBody = z.object({
  name: z.string().min(1).max(80),
  parentId: z.string().nullable().optional(),
  orderIndex: z.number().int().min(0).max(100000).optional()
})

const AttachmentBody = z.object({
  uploadId: z.string().min(1),
  kind: z.enum(['file', 'image', 'cover', 'reference']).default('file'),
  orderIndex: z.number().int().min(0).max(100000).optional()
})

const PublishBody = z.object({
  title: z.string().min(1).max(240).optional(),
  excerpt: z.string().max(400).optional(),
  cover: z.string().url().optional().nullable(),
  tags: z.array(z.string()).max(20).optional(),
  type: z.enum(['article', 'video', 'question', 'announcement']).default('article'),
  category: z.string().max(60).optional(),
  visibility: z.enum(['public', 'unlisted', 'private']).default('public')
})

const NoteReorderBody = z.object({
  noteId: z.string().min(1),
  targetFolderId: z.string().nullable(),
  targetIndex: z.number().int().min(0).max(100000)
})

const FolderReorderBody = z.object({
  folderId: z.string().min(1),
  targetParentId: z.string().nullable(),
  targetIndex: z.number().int().min(0).max(100000)
})

// 中文摘要：粗略统计中英文字数，用于笔记 metadata
function getWordCount(contentMarkdown?: string) {
  return (contentMarkdown?.match(/[\u4e00-\u9fa5]|[A-Za-z0-9]+/g) || []).length
}

// 中文摘要：校验目录归属，避免跨账号操作
async function assertFolderOwnership(app: FastifyInstance, userId: string, folderId?: string | null) {
  if (!folderId) return null
  const folder = await app.prisma.noteFolder.findUnique({ where: { id: folderId } })
  if (!folder || folder.ownerId !== userId) throw app.httpErrors.badRequest('目录不存在或无权使用')
  return folder
}

// 中文摘要：校验笔记归属，否则抛出 403
async function assertNoteOwnership(app: FastifyInstance, userId: string, noteId: string) {
  const note = await app.prisma.note.findUnique({ where: { id: noteId } })
  if (!note || note.ownerId !== userId) throw app.httpErrors.forbidden('笔记不存在或无权访问')
  return note
}

// 中文摘要：移动目录前校验目标合法，禁止形成环
async function assertFolderMoveTarget(app: FastifyInstance, userId: string, folderId: string, targetParentId?: string | null) {
  if (!targetParentId) return null
  if (targetParentId === folderId) throw app.httpErrors.badRequest('目录不能移动到自身下方')
  const target = await app.prisma.noteFolder.findUnique({ where: { id: targetParentId } })
  if (!target || target.ownerId !== userId) throw app.httpErrors.badRequest('目标目录不存在或无权访问')

  let cursor: typeof target | null = target
  while (cursor) {
    if (cursor.id === folderId) throw app.httpErrors.badRequest('目录不能移动到自身或子目录下')
    cursor = cursor.parentId ? await app.prisma.noteFolder.findUnique({ where: { id: cursor.parentId } }) : null
  }

  return target
}

export function registerNoteRoutes(app: FastifyInstance) {
  // 中文摘要：返回当前用户的全部笔记目录
  app.get('/note-folders', { preHandler: app.authenticate }, async (req) => {
    return app.prisma.noteFolder.findMany({
      where: { ownerId: req.user!.sub },
      orderBy: [{ parentId: 'asc' }, { orderIndex: 'asc' }, { createdAt: 'asc' }]
    })
  })

  // 中文摘要：创建一个新的笔记目录
  app.post('/note-folders', { preHandler: app.authenticate }, async (req) => {
    const body = FolderBody.parse(req.body)
    if (body.parentId) {
      const parent = await app.prisma.noteFolder.findUnique({ where: { id: body.parentId } })
      if (!parent || parent.ownerId !== req.user!.sub) throw app.httpErrors.badRequest('父目录不存在或无权访问')
    }

    return app.prisma.noteFolder.create({
      data: {
        ownerId: req.user!.sub,
        name: body.name,
        parentId: body.parentId ?? null,
        orderIndex: body.orderIndex ?? 0
      }
    })
  })

  // 中文摘要：更新笔记目录的名称或层级
  app.put('/note-folders/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = FolderBody.partial().parse(req.body)
    const existing = await app.prisma.noteFolder.findUnique({ where: { id } })
    if (!existing || existing.ownerId !== req.user!.sub) throw app.httpErrors.forbidden('目录不存在或无权访问')

    if (body.parentId !== undefined) {
      await assertFolderMoveTarget(app, req.user!.sub, id, body.parentId)
    }

    return app.prisma.noteFolder.update({
      where: { id },
      data: {
        name: body.name,
        parentId: body.parentId === undefined ? undefined : body.parentId,
        orderIndex: body.orderIndex
      }
    })
  })

  // 中文摘要：拖拽重排笔记目录的父级与顺序
  app.post('/note-folders/reorder', { preHandler: app.authenticate }, async (req) => {
    const body = FolderReorderBody.parse(req.body)
    const userId = req.user!.sub
    const folder = await app.prisma.noteFolder.findUnique({ where: { id: body.folderId } })
    if (!folder || folder.ownerId !== userId) throw app.httpErrors.forbidden('目录不存在或无权访问')
    await assertFolderMoveTarget(app, userId, folder.id, body.targetParentId)

    const sourceParentId = folder.parentId ?? null
    const targetParentId = body.targetParentId ?? null

    await app.prisma.$transaction(async (tx) => {
      const sourceSiblings = await tx.noteFolder.findMany({
        where: { ownerId: userId, parentId: sourceParentId },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
      })
      const targetSiblings = sourceParentId === targetParentId
        ? sourceSiblings
        : await tx.noteFolder.findMany({
            where: { ownerId: userId, parentId: targetParentId },
            orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
          })

      const sourceWithout = sourceSiblings.filter((item) => item.id !== folder.id)
      const targetWithout = targetSiblings.filter((item) => item.id !== folder.id)
      const insertIndex = Math.max(0, Math.min(body.targetIndex, targetWithout.length))
      const reorderedTarget = [...targetWithout]
      reorderedTarget.splice(insertIndex, 0, { ...folder, parentId: targetParentId })

      for (const [index, item] of reorderedTarget.entries()) {
        await tx.noteFolder.update({
          where: { id: item.id },
          data: {
            parentId: targetParentId,
            orderIndex: index
          }
        })
      }

      if (sourceParentId !== targetParentId) {
        for (const [index, item] of sourceWithout.entries()) {
          await tx.noteFolder.update({
            where: { id: item.id },
            data: { orderIndex: index }
          })
        }
      }
    })

    return { ok: true }
  })

  // 中文摘要：删除空笔记目录
  app.delete('/note-folders/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.noteFolder.findUnique({ where: { id } })
    if (!existing || existing.ownerId !== req.user!.sub) throw app.httpErrors.forbidden('目录不存在或无权访问')

    await app.prisma.$transaction(async (tx) => {
      await tx.note.updateMany({ where: { ownerId: req.user!.sub, folderId: id }, data: { folderId: null } })
      await tx.noteFolder.updateMany({ where: { ownerId: req.user!.sub, parentId: id }, data: { parentId: existing.parentId ?? null } })
      await tx.noteFolder.delete({ where: { id } })
    })

    return { ok: true }
  })

  // 中文摘要：返回当前用户的全部笔记列表（按目录与排序）
  app.get('/notes', { preHandler: app.authenticate }, async (req) => {
    return app.prisma.note.findMany({
      where: { ownerId: req.user!.sub },
      include: {
        folder: true,
        attachments: {
          include: { upload: true },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
        }
      },
      orderBy: [{ pinned: 'desc' }, { folderId: 'asc' }, { orderIndex: 'asc' }, { updatedAt: 'desc' }],
      take: 200
    })
  })

  // 中文摘要：获取单条笔记详情（含附件）
  app.get('/notes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const note = await app.prisma.note.findUnique({
      where: { id },
      include: {
        folder: true,
        attachments: {
          include: { upload: true },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
        },
        publishLinks: {
          include: { post: true },
          orderBy: { createdAt: 'desc' }
        }
      }
    })
    if (!note) throw app.httpErrors.notFound()
    if (note.ownerId !== req.user!.sub && !note.isPublic) throw app.httpErrors.forbidden()
    return note
  })

  // 中文摘要：新建笔记并写入初始版本
  app.post('/notes', { preHandler: app.authenticate }, async (req) => {
    const body = NoteBody.parse(req.body)
    await assertFolderOwnership(app, req.user!.sub, body.folderId)
    const orderIndex = body.orderIndex ?? await app.prisma.note.count({
      where: { ownerId: req.user!.sub, folderId: body.folderId ?? null }
    })
    const created = await app.prisma.note.create({
      data: {
        ownerId: req.user!.sub,
        title: body.title,
        contentMarkdown: body.contentMarkdown,
        tags: body.tags,
        isPublic: body.isPublic,
        pinned: body.pinned,
        folderId: body.folderId || null,
        orderIndex,
        wordCount: getWordCount(body.contentMarkdown)
      },
      include: {
        folder: true,
        attachments: { include: { upload: true } }
      }
    })

    await publishNoteEvent({
      type: body.isPublic ? 'note.published' : 'note.created',
      userId: req.user!.sub,
      noteId: created.id,
      title: created.title,
      visibility: created.isPublic ? 'public' : 'private',
      wordCount: created.wordCount,
      tags: created.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: { pinned: created.pinned, folderId: created.folderId }
    })

    // 社区埋点（fire-and-forget，不阻塞响应）
    void publishTrackEvent({
      eventName: 'content.note.created',
      category: 'content',
      userId: req.user!.sub,
      properties: {
        noteId: created.id,
        folderId: created.folderId,
        wordCount: created.wordCount,
        tagsCount: (created.tags || []).length,
        isPublic: created.isPublic,
      },
      context: { platform: 'web' },
    })

    return created
  })

  // 中文摘要：更新笔记内容，支持乐观锁与版本快照
  app.put('/notes/:id', { preHandler: app.authenticate }, async (req, reply) => {
    const id = (req.params as { id: string }).id
    const body = NoteBody.partial().parse(req.body)
    const existing = await assertNoteOwnership(app, req.user!.sub, id)
    if (body.folderId !== undefined) await assertFolderOwnership(app, req.user!.sub, body.folderId)

    // Optimistic concurrency: detect cross-tab / multi-device conflicts before clobbering.
    if (body.expectedUpdatedAt) {
      const expected = new Date(body.expectedUpdatedAt).getTime()
      const current = existing.updatedAt.getTime()
      // Allow 500ms slack to absorb clock skew & nanosecond rounding.
      if (Math.abs(current - expected) > 500) {
        reply.code(409)
        return {
          code: 'CONFLICT',
          message: '笔记已在其他位置被修改，请刷新后重试',
          serverUpdatedAt: existing.updatedAt.toISOString(),
          serverContentMarkdown: existing.contentMarkdown,
          serverTitle: existing.title
        }
      }
    }

    // Snapshot current version BEFORE applying changes, if the edit is substantial.
    const nextContent = body.contentMarkdown
    const shouldSnapshot = await (async () => {
      if (nextContent === undefined) return false
      const diff = Math.abs(nextContent.length - existing.contentMarkdown.length)
      if (diff < REVISION_MIN_DIFF) return false
      // Throttle: skip if we already snapshotted recently for autosave
      if (body.revisionReason === 'autosave' || !body.revisionReason) {
        const lastRev = await app.prisma.noteRevision.findFirst({
          where: { noteId: id },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true }
        })
        if (lastRev && Date.now() - lastRev.createdAt.getTime() < REVISION_MIN_INTERVAL_MS) {
          return false
        }
      }
      return true
    })()

    if (shouldSnapshot) {
      await app.prisma.noteRevision.create({
        data: {
          noteId: id,
          ownerId: existing.ownerId,
          title: existing.title,
          contentMarkdown: existing.contentMarkdown,
          tags: existing.tags,
          wordCount: existing.wordCount,
          reason: body.revisionReason ?? 'autosave',
          diffSize: Math.abs((nextContent ?? '').length - existing.contentMarkdown.length)
        }
      })

      // Trim history to keep latest N
      const overflow = await app.prisma.noteRevision.findMany({
        where: { noteId: id },
        orderBy: { createdAt: 'desc' },
        skip: REVISION_KEEP_PER_NOTE,
        select: { id: true }
      })
      if (overflow.length) {
        await app.prisma.noteRevision.deleteMany({
          where: { id: { in: overflow.map((r) => r.id) } }
        })
      }
    }

    // Strip control-only fields before applying the write
    const { expectedUpdatedAt: _eu, revisionReason: _rr, ...writable } = body

    const updated = await app.prisma.note.update({
      where: { id },
      data: {
        ...writable,
        wordCount: writable.contentMarkdown === undefined ? undefined : getWordCount(writable.contentMarkdown)
      },
      include: {
        folder: true,
        attachments: {
          include: { upload: true },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
        }
      }
    })

    const eventType = body.isPublic === true && !existing.isPublic
      ? 'note.published'
      : body.pinned === true && !existing.pinned
        ? 'note.pinned'
        : 'note.updated'

    await publishNoteEvent({
      type: eventType,
      userId: req.user!.sub,
      noteId: updated.id,
      title: updated.title,
      visibility: updated.isPublic ? 'public' : 'private',
      wordCount: updated.wordCount,
      tags: updated.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: {
        previousVisibility: existing.isPublic ? 'public' : 'private',
        previousPinned: existing.pinned,
        currentPinned: updated.pinned,
        previousFolderId: existing.folderId,
        currentFolderId: updated.folderId
      }
    })

    return updated
  })

  // 中文摘要：拖拽调整笔记所属目录与顺序
  app.post('/notes/reorder', { preHandler: app.authenticate }, async (req) => {
    const body = NoteReorderBody.parse(req.body)
    const userId = req.user!.sub
    const note = await assertNoteOwnership(app, userId, body.noteId)
    await assertFolderOwnership(app, userId, body.targetFolderId)

    const sourceFolderId = note.folderId ?? null
    const targetFolderId = body.targetFolderId ?? null

    await app.prisma.$transaction(async (tx) => {
      const sourceSiblings = await tx.note.findMany({
        where: { ownerId: userId, folderId: sourceFolderId },
        orderBy: [{ orderIndex: 'asc' }, { updatedAt: 'desc' }]
      })
      const targetSiblings = sourceFolderId === targetFolderId
        ? sourceSiblings
        : await tx.note.findMany({
            where: { ownerId: userId, folderId: targetFolderId },
            orderBy: [{ orderIndex: 'asc' }, { updatedAt: 'desc' }]
          })

      const sourceWithout = sourceSiblings.filter((item) => item.id !== note.id)
      const targetWithout = targetSiblings.filter((item) => item.id !== note.id)
      const insertIndex = Math.max(0, Math.min(body.targetIndex, targetWithout.length))
      const reorderedTarget = [...targetWithout]
      reorderedTarget.splice(insertIndex, 0, { ...note, folderId: targetFolderId })

      for (const [index, item] of reorderedTarget.entries()) {
        await tx.note.update({
          where: { id: item.id },
          data: {
            folderId: targetFolderId,
            orderIndex: index
          }
        })
      }

      if (sourceFolderId !== targetFolderId) {
        for (const [index, item] of sourceWithout.entries()) {
          await tx.note.update({
            where: { id: item.id },
            data: { orderIndex: index }
          })
        }
      }
    })

    return { ok: true }
  })

  // 中文摘要：把笔记发布为社区帖子，建立关联
  app.post('/notes/:id/publish', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = PublishBody.parse(req.body)
    const note = await app.prisma.note.findUnique({
      where: { id },
      include: {
        attachments: {
          include: { upload: true },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
        },
        publishLinks: {
          include: { post: true },
          orderBy: { createdAt: 'desc' }
        }
      }
    })
    if (!note || note.ownerId !== req.user!.sub) throw app.httpErrors.forbidden('笔记不存在或无权访问')

    const excerpt = body.excerpt || note.contentMarkdown.replace(/[#*_`>\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180)
    const attachmentCover = note.attachments.find((item) => item.kind === 'cover' || item.kind === 'image')?.upload?.url
    const cover = body.cover === undefined ? (attachmentCover || null) : body.cover
    const latestLink = note.publishLinks[0]

    const post = latestLink?.post
      ? await app.prisma.post.update({
          where: { id: latestLink.postId },
          data: {
            title: body.title || note.title,
            excerpt,
            contentMarkdown: note.contentMarkdown,
            cover,
            tags: body.tags || note.tags,
            type: body.type.toUpperCase() as any,
            category: body.category,
            visibility: body.visibility.toUpperCase() as any,
            publishedAt: new Date()
          }
        })
      : await app.prisma.post.create({
          data: {
            authorId: req.user!.sub,
            title: body.title || note.title,
            excerpt,
            contentMarkdown: note.contentMarkdown,
            cover,
            tags: body.tags || note.tags,
            type: body.type.toUpperCase() as any,
            category: body.category,
            visibility: body.visibility.toUpperCase() as any,
            publishedAt: new Date()
          }
        })

    const link = latestLink
      ? await app.prisma.notePublishLink.update({
          where: { id: latestLink.id },
          data: { postId: post.id, channel: 'post', status: 'published' },
          include: { post: true }
        })
      : await app.prisma.notePublishLink.create({
          data: { ownerId: req.user!.sub, noteId: note.id, postId: post.id, channel: 'post', status: 'published' },
          include: { post: true }
        })

    if (!note.isPublic) {
      await app.prisma.note.update({ where: { id: note.id }, data: { isPublic: true } })
    }

    await publishNoteEvent({
      type: 'note.published',
      userId: req.user!.sub,
      noteId: note.id,
      title: body.title || note.title,
      visibility: body.visibility === 'private' ? 'private' : 'public',
      wordCount: note.wordCount,
      tags: body.tags || note.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: { postId: post.id, publishLinkId: link.id, channel: link.channel, status: link.status }
    })
    void publishTrackEvent({
      eventName: 'content.note.published',
      category: 'content',
      userId: req.user!.sub,
      properties: {
        noteId: note.id,
        postId: post.id,
        publishLinkId: link.id,
        channel: link.channel,
        visibility: body.visibility,
      },
    })
    void publishTrackEvent({
      eventName: 'content.post.created',
      category: 'content',
      userId: req.user!.sub,
      properties: {
        postId: post.id,
        type: body.type,
        category: body.category,
        wordCount: note.wordCount,
        source: 'note-publish',
      },
    })
    return {
      ok: true,
      postId: post.id,
      postUrl: `/post/${post.id}`,
      publishLink: link
    }
  })

  // 中文摘要：把已上传文件挂载为笔记附件
  app.post('/notes/:id/attachments', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = AttachmentBody.parse(req.body)
    const note = await assertNoteOwnership(app, req.user!.sub, id)
    const upload = await app.prisma.upload.findUnique({ where: { id: body.uploadId } })
    if (!upload || upload.ownerId !== req.user!.sub) throw app.httpErrors.badRequest('上传文件不存在或无权绑定')

    const attachment = await app.prisma.noteAttachment.upsert({
      where: { noteId_uploadId: { noteId: id, uploadId: body.uploadId } },
      update: {
        kind: body.kind,
        orderIndex: body.orderIndex ?? 0,
        ownerId: req.user!.sub
      },
      create: {
        ownerId: req.user!.sub,
        noteId: id,
        uploadId: body.uploadId,
        kind: body.kind,
        orderIndex: body.orderIndex ?? 0
      },
      include: { upload: true }
    })

    await publishNoteEvent({
      type: 'note.updated',
      userId: req.user!.sub,
      noteId: note.id,
      title: note.title,
      visibility: note.isPublic ? 'public' : 'private',
      wordCount: note.wordCount,
      tags: note.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: {
        attachmentAction: 'upsert',
        attachmentId: attachment.id,
        uploadId: attachment.uploadId,
        kind: attachment.kind
      }
    })

    return attachment
  })

  // 中文摘要：删除笔记附件并解除文件关联
  app.delete('/notes/:id/attachments/:attachmentId', { preHandler: app.authenticate }, async (req) => {
    const { id, attachmentId } = req.params as { id: string; attachmentId: string }
    const note = await assertNoteOwnership(app, req.user!.sub, id)
    const attachment = await app.prisma.noteAttachment.findUnique({ where: { id: attachmentId } })
    if (!attachment || attachment.noteId !== id || attachment.ownerId !== req.user!.sub) {
      throw app.httpErrors.notFound('附件不存在')
    }

    await app.prisma.noteAttachment.delete({ where: { id: attachmentId } })

    await publishNoteEvent({
      type: 'note.updated',
      userId: req.user!.sub,
      noteId: note.id,
      title: note.title,
      visibility: note.isPublic ? 'public' : 'private',
      wordCount: note.wordCount,
      tags: note.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: {
        attachmentAction: 'delete',
        attachmentId
      }
    })

    return { ok: true }
  })

  // -------- Note revisions (version history) --------
  // 中文摘要：列出笔记的历史版本快照
  app.get('/notes/:id/revisions', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    await assertNoteOwnership(app, req.user!.sub, id)
    const items = await app.prisma.noteRevision.findMany({
      where: { noteId: id },
      orderBy: { createdAt: 'desc' },
      take: REVISION_KEEP_PER_NOTE,
      select: {
        id: true,
        title: true,
        wordCount: true,
        diffSize: true,
        reason: true,
        createdAt: true
      }
    })
    return { items }
  })

  // 中文摘要：读取指定历史版本的笔记内容
  app.get('/notes/:id/revisions/:revId', { preHandler: app.authenticate }, async (req) => {
    const { id, revId } = req.params as { id: string; revId: string }
    await assertNoteOwnership(app, req.user!.sub, id)
    const revision = await app.prisma.noteRevision.findUnique({ where: { id: revId } })
    if (!revision || revision.noteId !== id) throw app.httpErrors.notFound('版本不存在')
    return revision
  })

  // 中文摘要：把笔记恢复到指定的历史版本
  app.post('/notes/:id/revisions/:revId/restore', { preHandler: app.authenticate }, async (req) => {
    const { id, revId } = req.params as { id: string; revId: string }
    const existing = await assertNoteOwnership(app, req.user!.sub, id)
    const revision = await app.prisma.noteRevision.findUnique({ where: { id: revId } })
    if (!revision || revision.noteId !== id) throw app.httpErrors.notFound('版本不存在')

    // Snapshot the current state as a 'restore' marker before overwriting
    await app.prisma.noteRevision.create({
      data: {
        noteId: id,
        ownerId: existing.ownerId,
        title: existing.title,
        contentMarkdown: existing.contentMarkdown,
        tags: existing.tags,
        wordCount: existing.wordCount,
        reason: 'restore',
        diffSize: Math.abs(revision.contentMarkdown.length - existing.contentMarkdown.length)
      }
    })

    const restored = await app.prisma.note.update({
      where: { id },
      data: {
        title: revision.title,
        contentMarkdown: revision.contentMarkdown,
        tags: revision.tags,
        wordCount: revision.wordCount
      },
      include: {
        folder: true,
        attachments: {
          include: { upload: true },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
        }
      }
    })

    await publishNoteEvent({
      type: 'note.updated',
      userId: req.user!.sub,
      noteId: restored.id,
      title: restored.title,
      visibility: restored.isPublic ? 'public' : 'private',
      wordCount: restored.wordCount,
      tags: restored.tags,
      triggeredAt: Date.now(),
      source: 'notes-route',
      meta: { restoredFromRevision: revId }
    })

    return restored
  })

  // 中文摘要：删除一条笔记及其关联数据
  app.delete('/notes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await assertNoteOwnership(app, req.user!.sub, id)
    await app.prisma.note.delete({ where: { id } })

    await publishNoteEvent({
      type: 'note.deleted',
      userId: req.user!.sub,
      noteId: existing.id,
      title: existing.title,
      visibility: existing.isPublic ? 'public' : 'private',
      wordCount: existing.wordCount,
      tags: existing.tags,
      triggeredAt: Date.now(),
      source: 'notes-route'
    })

    return { ok: true }
  })
}
