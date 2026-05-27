// ─────────────────────────────────────────────────────────────
// 视频语义信息生成
// 用 AI 基于 title + description + tags + chapters 提炼出：
//   - semanticSummary: 视频内容的中文摘要（150-300 字）
//   - semanticTopics: 主题词数组（5-10 个，用于学习节点推荐与全站语义搜索）
// 不依赖 ASR 真实转录，纯靠元数据 + AI 推理
// ─────────────────────────────────────────────────────────────

import type { PrismaClient } from '@prisma/client'
import { routeChatResult } from './ai.js'
import { recordAiUsageLog } from './ai-metering.js'

const SYSTEM_PROMPT = [
  '你是视频语义提炼助手。基于给定的视频元信息，输出该视频"很可能在讲什么"的语义摘要与主题词。',
  '注意：你不能直接看到视频画面与声音，只能根据标题、简介、标签、章节推断。',
  '',
  '只输出 JSON：',
  '{',
  '  "summary": "对该视频内容的中文摘要（150-300 字）。包含：核心主题 / 适合的学习场景 / 关键涵盖点 / 难度层级估计。",',
  '  "topics": ["主题词1", "主题词2", ...]  // 5-10 个，简洁名词或短语；不超过 12 字',
  '}',
  '',
  '规则：',
  '- 摘要要写"内容是什么"而不是"标题是什么"。从元信息推断这条视频面向哪类学习者，回答了哪些问题。',
  '- 当元信息不足时（如 description 为空），直接基于 title + tags 谨慎推断；不要编造画面里出现的具体例子。',
  '- 严格遵守"不确定的不写"的原则。但摘要不能太短，至少要把"讲什么主题、适合谁、覆盖哪些子点"说清楚。',
  '- topics 应该是可被检索匹配的关键词。不要写"教学视频""学习"这种无信息量的词。'
].join('\n')

export type VideoSemanticPayload = {
  summary: string
  topics: string[]
}

export async function generateVideoSemantic(opts: {
  prisma: PrismaClient
  videoId: string
  // 触发者，可选；用于 AI 使用日志归因
  triggeredByUserId?: string
}): Promise<VideoSemanticPayload | null> {
  const { prisma, videoId, triggeredByUserId } = opts
  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: { id: true, title: true, description: true, tags: true, chapters: true, duration: true }
  })
  if (!video) return null

  const chapterText = (() => {
    if (!video.chapters || !Array.isArray(video.chapters)) return ''
    const items = (video.chapters as Array<{ time: number; title: string }>)
      .filter((c) => c && typeof c.title === 'string')
      .slice(0, 30)
    if (!items.length) return ''
    return items.map((c, idx) => `${idx + 1}. [${Math.floor(c.time)}s] ${c.title}`).join('\n')
  })()

  const userPrompt = [
    `标题：${video.title}`,
    video.description ? `简介：${video.description.slice(0, 1500)}` : '简介：(无)',
    `标签：${(video.tags || []).join('、') || '(无)'}`,
    typeof video.duration === 'number' ? `时长：约 ${Math.floor(video.duration / 60)} 分钟（${video.duration} 秒）` : '',
    chapterText ? `章节：\n${chapterText}` : ''
  ].filter(Boolean).join('\n')

  const messages = [
    { role: 'system' as const, content: SYSTEM_PROMPT },
    { role: 'user' as const, content: userPrompt }
  ]
  const startedAt = Date.now()
  try {
    const { text, route } = await routeChatResult(messages, undefined, 'chat')
    // 解析 JSON
    let cleaned = text.trim()
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (fence) cleaned = fence[1].trim()
    let parsed: any
    try { parsed = JSON.parse(cleaned) } catch {
      // 兜底：尝试截取首个 { ... }
      const startIdx = cleaned.indexOf('{')
      const endIdx = cleaned.lastIndexOf('}')
      if (startIdx >= 0 && endIdx > startIdx) {
        try { parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) } catch { /* ignore */ }
      }
    }
    if (!parsed || typeof parsed.summary !== 'string') return null

    const summary = String(parsed.summary).trim().slice(0, 800)
    const topics: string[] = Array.isArray(parsed.topics)
      ? parsed.topics.map((t: any) => String(t).trim()).filter((t: string) => t && t.length <= 24).slice(0, 12)
      : []

    if (triggeredByUserId) {
      await recordAiUsageLog({
        prisma,
        userId: triggeredByUserId,
        provider: route.providerId,
        model: route.model,
        messages,
        responseText: text,
        scene: 'chat',
        source: 'video.semantic.generate',
        latencyMs: Date.now() - startedAt,
        status: 'success',
        metadata: { routeSource: route.source, routeReason: route.reason, complexity: route.complexity, videoId }
      }).catch(() => undefined)
    }

    await prisma.video.update({
      where: { id: videoId },
      data: {
        semanticSummary: summary,
        semanticTopics: topics,
        semanticGeneratedAt: new Date(),
        semanticModel: route.model
      } as any  // 兼容尚未 prisma generate 的开发环境
    }).catch(() => undefined)

    return { summary, topics }
  } catch (err: any) {
    if (triggeredByUserId) {
      await recordAiUsageLog({
        prisma,
        userId: triggeredByUserId,
        provider: 'unknown',
        model: 'unknown',
        messages,
        scene: 'chat',
        source: 'video.semantic.generate',
        latencyMs: Date.now() - startedAt,
        status: 'error',
        errorMessage: String(err?.message || err || '未知错误').slice(0, 400),
        metadata: { videoId }
      }).catch(() => undefined)
    }
    return null
  }
}
