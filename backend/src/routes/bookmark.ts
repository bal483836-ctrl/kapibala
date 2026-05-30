/**
 * 收藏夹路由模块
 * 模块职责：管理用户收藏夹与跨类型收藏（帖子/视频/想法/工具/资源）
 * 主要端点分类：
 *   - 收藏夹 CRUD：/bookmark-folders
 *   - 收藏操作：/bookmarks、/bookmarks/check、/bookmarks/:id/move
 * 涉及表/服务：BookmarkFolder、Bookmark、Post、Tool 等内容主表
 */
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

// ── Zod Schemas ──
const CreateFolderBody = z.object({
  name: z.string().min(1).max(50),
  description: z.string().max(200).optional().default(''),
  icon: z.string().max(10).optional().default('📁'),
})

const UpdateFolderBody = z.object({
  name: z.string().min(1).max(50).optional(),
  description: z.string().max(200).optional(),
  icon: z.string().max(10).optional(),
})

const BookmarkBody = z.object({
  targetType: z.enum(['post', 'video', 'idea', 'tool', 'resource']),
  targetId: z.string().min(1),
  folderId: z.string().nullable().optional(),
  targetTitle: z.string().max(200).optional(),
  targetCover: z.string().max(500).optional(),
})

const MoveBookmarkBody = z.object({
  folderId: z.string().nullable(),
})

const VALID_TARGET_TYPES = ['post', 'video', 'idea', 'tool', 'resource'] as const

// 中文摘要：确保 Prisma 已生成收藏相关模型，否则返回 503
function assertBookmarkModelsAvailable(app: FastifyInstance) {
  const prisma = app.prisma as any
  if (!prisma.bookmarkFolder || !prisma.bookmark) {
    throw app.httpErrors.serviceUnavailable(
      '收藏功能数据库模型尚未初始化，请在 backend 执行 pnpm prisma:generate && pnpm prisma:deploy 后重启服务',
    )
  }
}

// 中文摘要：将 Prisma 表缺失错误转换为更友好的 503 异常
function rethrowBookmarkStorageError(app: FastifyInstance, err: any): never {
  if (err?.code === 'P2021' || err?.code === 'P2022') {
    throw app.httpErrors.serviceUnavailable(
      '收藏功能数据库迁移尚未执行，请在 backend 执行 pnpm prisma:deploy 后重启服务',
    )
  }
  throw err
}

export function registerBookmarkRoutes(app: FastifyInstance) {
  app.addHook('preHandler', async (req) => {
    if (req.url.includes('/bookmark-folders') || req.url.includes('/bookmarks')) {
      assertBookmarkModelsAvailable(app)
    }
  })

  // ════════════════════════════════════════
  // 收藏夹 CRUD
  // ════════════════════════════════════════

  // 获取当前用户的所有收藏夹
  app.get('/bookmark-folders', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    try {
      const folders = await app.prisma.bookmarkFolder.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        include: { _count: { select: { bookmarks: true } } },
      })
      return folders.map((f: any) => ({
        id: f.id,
        name: f.name,
        description: f.description || '',
        icon: f.icon || '📁',
        isDefault: f.isDefault,
        itemCount: f._count.bookmarks,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
      }))
    } catch (err) {
      rethrowBookmarkStorageError(app, err)
    }
  })

  // 创建收藏夹
  app.post('/bookmark-folders', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const body = CreateFolderBody.parse(req.body)

    // 检查同名收藏夹
    const existing = await app.prisma.bookmarkFolder.findFirst({
      where: { userId, name: body.name },
    })
    if (existing) throw app.httpErrors.conflict('已存在同名收藏夹')

    const folder = await app.prisma.bookmarkFolder.create({
      data: {
        userId,
        name: body.name,
        description: body.description || '',
        icon: body.icon || '📁',
      },
    })
    return {
      id: folder.id,
      name: folder.name,
      description: folder.description,
      icon: folder.icon,
      isDefault: folder.isDefault,
      itemCount: 0,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
    }
  })

  // 更新收藏夹
  app.put('/bookmark-folders/:id', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const folderId = (req.params as { id: string }).id
    const body = UpdateFolderBody.parse(req.body)

    const folder = await app.prisma.bookmarkFolder.findUnique({ where: { id: folderId } })
    if (!folder || folder.userId !== userId) throw app.httpErrors.notFound('收藏夹不存在')
    if (folder.isDefault && body.name) throw app.httpErrors.badRequest('默认收藏夹不可改名')

    // 检查同名
    if (body.name && body.name !== folder.name) {
      const dup = await app.prisma.bookmarkFolder.findFirst({ where: { userId, name: body.name } })
      if (dup) throw app.httpErrors.conflict('已存在同名收藏夹')
    }

    const updated = await app.prisma.bookmarkFolder.update({
      where: { id: folderId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.icon !== undefined ? { icon: body.icon } : {}),
      },
    })
    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      icon: updated.icon,
      isDefault: updated.isDefault,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    }
  })

  // 删除收藏夹（内容移到未分类）
  app.delete('/bookmark-folders/:id', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const folderId = (req.params as { id: string }).id

    const folder = await app.prisma.bookmarkFolder.findUnique({ where: { id: folderId } })
    if (!folder || folder.userId !== userId) throw app.httpErrors.notFound('收藏夹不存在')
    if (folder.isDefault) throw app.httpErrors.badRequest('默认收藏夹不可删除')

    // 将该收藏夹中的收藏移到未分类（folderId = null）
    await app.prisma.bookmark.updateMany({
      where: { folderId },
      data: { folderId: null },
    })
    await app.prisma.bookmarkFolder.delete({ where: { id: folderId } })
    return { ok: true }
  })

  // ════════════════════════════════════════
  // 统一收藏 / 取消收藏
  // ════════════════════════════════════════

  // 收藏内容到指定收藏夹
  app.post('/bookmarks', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const body = BookmarkBody.parse(req.body)

    // 验证 folderId 归属
    if (body.folderId) {
      const folder = await app.prisma.bookmarkFolder.findUnique({ where: { id: body.folderId } })
      if (!folder || folder.userId !== userId) throw app.httpErrors.badRequest('收藏夹不存在')
    }

    // 检查是否已收藏
    const existing = await app.prisma.bookmark.findUnique({
      where: { userId_targetType_targetId: { userId, targetType: body.targetType, targetId: body.targetId } },
    })

    if (existing) {
      // 已收藏：更新收藏夹
      if (body.folderId !== undefined) {
        await app.prisma.bookmark.update({
          where: { id: existing.id },
          data: { folderId: body.folderId },
        })
      }
      return { bookmarked: true, folderId: body.folderId ?? existing.folderId, updated: true }
    }

    // 对具备强外键的内容先做显式存在性校验，避免外键异常变成 500
    if (body.targetType === 'post') {
      const post = await app.prisma.post.findUnique({ where: { id: body.targetId }, select: { id: true } })
      if (!post) throw app.httpErrors.notFound('帖子不存在或已被删除')
    }
    // 新收藏
    const bookmark = await app.prisma.bookmark.create({
      data: {
        userId,
        targetType: body.targetType,
        targetId: body.targetId,
        targetTitle: body.targetTitle || null,
        targetCover: body.targetCover || null,
        folderId: body.folderId || null,
        // 兼容旧 postId 字段
        ...(body.targetType === 'post' ? { postId: body.targetId } : {}),
      },
    })

    // 更新内容的收藏计数
    await updateCollectsCount(app, body.targetType, body.targetId, 1)

    return { bookmarked: true, folderId: bookmark.folderId, bookmarkId: bookmark.id }
  })

  // 取消收藏
  app.delete('/bookmarks', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const query = req.query as Record<string, string>
    const targetType = query.targetType
    const targetId = query.targetId

    if (!targetType || !targetId) throw app.httpErrors.badRequest('缺少 targetType 或 targetId')
    if (!VALID_TARGET_TYPES.includes(targetType as any)) throw app.httpErrors.badRequest('无效的 targetType')

    const existing = await app.prisma.bookmark.findUnique({
      where: { userId_targetType_targetId: { userId, targetType, targetId } },
    })
    if (!existing) return { bookmarked: false }

    await app.prisma.bookmark.delete({ where: { id: existing.id } })
    await updateCollectsCount(app, targetType, targetId, -1)

    return { bookmarked: false }
  })

  // 查询某内容是否已收藏（及所在收藏夹）
  app.get('/bookmarks/check', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const query = req.query as Record<string, string>
    const targetType = query.targetType
    const targetId = query.targetId

    if (!targetType || !targetId) throw app.httpErrors.badRequest('缺少 targetType 或 targetId')

    try {
      const bookmark = await app.prisma.bookmark.findUnique({
        where: { userId_targetType_targetId: { userId, targetType, targetId } },
      })
      return {
        bookmarked: !!bookmark,
        folderId: bookmark?.folderId || null,
      }
    } catch (err) {
      rethrowBookmarkStorageError(app, err)
    }
  })

  // 获取当前用户的所有收藏（支持按 targetType 和 folderId 过滤）
  app.get('/bookmarks', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const query = req.query as Record<string, string>
    const targetType = query.targetType
    const folderId = query.folderId // 'null' 表示未分类
    const page = Math.max(1, parseInt(query.page || '1', 10))
    const pageSize = Math.min(50, Math.max(1, parseInt(query.pageSize || '20', 10)))

    const where: any = { userId }
    if (targetType) where.targetType = targetType
    if (folderId === 'null') where.folderId = null
    else if (folderId) where.folderId = folderId

    const [total, items] = await Promise.all([
      app.prisma.bookmark.count({ where }),
      app.prisma.bookmark.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          folder: { select: { id: true, name: true, icon: true } },
        },
      }),
    ])

    return {
      total,
      page,
      pageSize,
      items: items.map((b: any) => ({
        id: b.id,
        targetType: b.targetType,
        targetId: b.targetId,
        targetTitle: b.targetTitle,
        targetCover: b.targetCover,
        folderId: b.folderId,
        folderName: b.folder?.name || null,
        folderIcon: b.folder?.icon || null,
        createdAt: b.createdAt,
      })),
    }
  })

  // 移动收藏到其他收藏夹
  app.put('/bookmarks/:id/move', { preHandler: app.authenticate }, async (req) => {
    const userId = req.user!.sub
    const bookmarkId = (req.params as { id: string }).id
    const body = MoveBookmarkBody.parse(req.body)

    const bookmark = await app.prisma.bookmark.findUnique({ where: { id: bookmarkId } })
    if (!bookmark || bookmark.userId !== userId) throw app.httpErrors.notFound('收藏不存在')

    if (body.folderId) {
      const folder = await app.prisma.bookmarkFolder.findUnique({ where: { id: body.folderId } })
      if (!folder || folder.userId !== userId) throw app.httpErrors.badRequest('收藏夹不存在')
    }

    await app.prisma.bookmark.update({
      where: { id: bookmarkId },
      data: { folderId: body.folderId },
    })
    return { ok: true, folderId: body.folderId }
  })
}

// ── 辅助：更新内容收藏计数 ──
// 中文摘要：根据收藏/取消收藏增减对应内容的计数字段
async function updateCollectsCount(app: FastifyInstance, targetType: string, targetId: string, delta: number) {
  try {
    const op = delta > 0 ? { increment: 1 } : { decrement: 1 }
    switch (targetType) {
      case 'post':
        await app.prisma.post.update({ where: { id: targetId }, data: { collectsCount: op } })
        break
      case 'idea':
        // Idea 没有 collectsCount，跳过
        break
      case 'video':
        // Video 没有 collectsCount，跳过
        break
      case 'tool':
        await app.prisma.tool.update({ where: { id: targetId }, data: { stars: op } })
        break
      case 'resource':
        // resource 可能是 model/dataset/skill/mcpServer，暂跳过
        break
    }
  } catch {
    // 静默失败，不影响收藏操作
  }
}
