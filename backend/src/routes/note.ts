import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

const NoteBody = z.object({
  title: z.string().max(240).default('未命名笔记'),
  contentMarkdown: z.string().default(''),
  tags: z.array(z.string()).default([]),
  isPublic: z.boolean().default(false),
  pinned: z.boolean().default(false),
  folderId: z.string().nullable().optional()
})

export function registerNoteRoutes(app: FastifyInstance) {
  app.get('/notes', { preHandler: app.authenticate }, async (req) => {
    return app.prisma.note.findMany({
      where: { ownerId: req.user!.sub },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      take: 200
    })
  })

  app.get('/notes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const note = await app.prisma.note.findUnique({ where: { id } })
    if (!note) throw app.httpErrors.notFound()
    if (note.ownerId !== req.user!.sub && !note.isPublic) throw app.httpErrors.forbidden()
    return note
  })

  app.post('/notes', { preHandler: app.authenticate }, async (req) => {
    const body = NoteBody.parse(req.body)
    const wordCount = (body.contentMarkdown.match(/[\u4e00-\u9fa5]|[A-Za-z0-9]+/g) || []).length
    return app.prisma.note.create({
      data: {
        ownerId: req.user!.sub,
        title: body.title, contentMarkdown: body.contentMarkdown,
        tags: body.tags, isPublic: body.isPublic, pinned: body.pinned,
        folderId: body.folderId || null, wordCount
      }
    })
  })

  app.put('/notes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const body = NoteBody.partial().parse(req.body)
    const existing = await app.prisma.note.findUnique({ where: { id } })
    if (!existing || existing.ownerId !== req.user!.sub) throw app.httpErrors.forbidden()
    const wordCount = body.contentMarkdown ? (body.contentMarkdown.match(/[\u4e00-\u9fa5]|[A-Za-z0-9]+/g) || []).length : undefined
    return app.prisma.note.update({ where: { id }, data: { ...body, wordCount } as any })
  })

  app.delete('/notes/:id', { preHandler: app.authenticate }, async (req) => {
    const id = (req.params as { id: string }).id
    const existing = await app.prisma.note.findUnique({ where: { id } })
    if (!existing || existing.ownerId !== req.user!.sub) throw app.httpErrors.forbidden()
    await app.prisma.note.delete({ where: { id } })
    return { ok: true }
  })
}
