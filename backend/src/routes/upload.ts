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
    await fsp.mkdir(uploadsRoot, { recursive: true })
    const ext = path.extname(data.filename) || '.png'
    const key = `avatars/${req.user!.sub}${ext}`
    const full = path.join(uploadsRoot, key)
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await pipeline(data.file, createWriteStream(full))
    const url = `/uploads/${key}`
    await app.prisma.user.update({ where: { id: req.user!.sub }, data: { avatar: url } })
    return { url }
  })
}
