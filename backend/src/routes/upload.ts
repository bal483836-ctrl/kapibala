import type { FastifyInstance } from 'fastify'
import { nanoid } from 'nanoid'
import { createWriteStream, promises as fsp } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { env } from '../config/index.js'

export function registerUploadRoutes(app: FastifyInstance) {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const uploadsRoot = path.resolve(here, '../../', env.UPLOAD_DIR)

  app.post('/uploads', { preHandler: app.authenticate }, async (req, reply) => {
    const data = await req.file()
    if (!data) return reply.badRequest('缺少文件')

    await fsp.mkdir(uploadsRoot, { recursive: true })
    const ext = path.extname(data.filename) || ''
    const key = `${new Date().toISOString().slice(0, 10)}/${nanoid(12)}${ext}`
    const full = path.join(uploadsRoot, key)
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await pipeline(data.file, createWriteStream(full))

    const stat = await fsp.stat(full)
    const record = await app.prisma.upload.create({
      data: {
        ownerId: req.user!.sub,
        url: `/uploads/${key}`,
        key,
        mimeType: data.mimetype || 'application/octet-stream',
        size: stat.size
      }
    })
    return { url: record.url, id: record.id, size: record.size }
  })

  app.post('/users/me/avatar', { preHandler: app.authenticate }, async (req, reply) => {
    const data = await req.file()
    if (!data) return reply.badRequest('缺少文件')

    // 校验文件类型
    const allowedMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']
    if (!allowedMimes.includes(data.mimetype)) {
      return reply.badRequest('仅支持 JPG/PNG/GIF/WebP/AVIF 格式')
    }

    await fsp.mkdir(uploadsRoot, { recursive: true })
    const ext = path.extname(data.filename) || '.png'
    // 使用 nanoid 生成唯一文件名，避免浏览器缓存旧头像
    const key = `avatars/${req.user!.sub}_${nanoid(8)}${ext}`
    const full = path.join(uploadsRoot, key)
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await pipeline(data.file, createWriteStream(full))

    // 校验文件大小（最大 5MB）
    const stat = await fsp.stat(full)
    if (stat.size > 5 * 1024 * 1024) {
      await fsp.unlink(full).catch(() => {})
      return reply.badRequest('头像文件不能超过 5MB')
    }

    // 清理旧头像文件
    const user = await app.prisma.user.findUnique({ where: { id: req.user!.sub }, select: { avatar: true } })
    if (user?.avatar && user.avatar.startsWith('/uploads/avatars/')) {
      const oldPath = path.join(uploadsRoot, user.avatar.replace('/uploads/', ''))
      await fsp.unlink(oldPath).catch(() => { /* 旧文件不存在则忽略 */ })
    }

    const url = `/uploads/${key}`
    await app.prisma.user.update({ where: { id: req.user!.sub }, data: { avatar: url } })
    return { url }
  })
}
