// ─────────────────────────────────────────────────────────────
// 右侧 IDE 编程环境路由
//
// 概念：CodeEnvPreset 是数据库里几套预设的环境模板（语言 + starter 文件 + 依赖）。
// 用户在学习节点页面唤出右侧 IDE 时，前端会按当前节点主题向后端询问"推荐 preset"。
// 后端用 AI（或简单关键词匹配）从内置 preset 里选最匹配的一个返回。
//
// 代码执行（/run）路由：
//   - python / javascript：当前生产沙箱基础设施未就绪 → 标记 forwardToClient=true，
//     前端用现有 quiz-runner 的 Pyodide / iframe 执行后回报。
//   - 其它语言（cpp/java/go/rust/sql 等）：暂无浏览器内 runtime，返回 unsupported；
//     未来对接 E2B / Riza / Modal / 自建 nsjail 等沙箱时只需替换 ServerExecutorService。
// ─────────────────────────────────────────────────────────────

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { routeChatResult } from '../services/ai.js'
import { parseJsonBlock } from './learn.js'
import { getCodeExecutor } from '../services/code-executor.js'

const PRESET_LIST_QUERY = z.object({
  language: z.string().trim().max(40).optional()
})

const SELECT_PRESET_BODY = z.object({
  nodeId: z.string().optional(),
  // 节点主题摘要（前端拼好的：title + subtitle + 关键 keypoints），AI 用这个挑 preset
  hint: z.string().max(2000).optional()
})

const RUN_CODE_BODY = z.object({
  language: z.string().min(1).max(40),
  code: z.string().max(50000),
  // 可选：多文件项目时支持额外文件
  files: z.array(z.object({
    filename: z.string().max(120),
    content: z.string().max(50000)
  })).max(20).optional(),
  stdin: z.string().max(8000).optional(),
  // 上下文：本次运行属于哪个学习节点（用于错误分析增强）
  nodeId: z.string().optional()
})

const EXPLAIN_ERROR_BODY = z.object({
  language: z.string().min(1).max(40),
  code: z.string().max(50000),
  errorOutput: z.string().max(20000),
  // 节点上下文摘要，让 AI 解释更贴合本节学习内容
  nodeContext: z.string().max(2000).optional()
})

// 浏览器能直接跑的语言（前端 quiz-runner 已覆盖）
// python → Pyodide / javascript → iframe / sql → sql.js / html → iframe 预览
const BROWSER_RUNNABLE_LANGS = new Set(['python', 'javascript', 'sql', 'html'])

export function registerCodeEnvRoutes(app: FastifyInstance) {
  // ── 列出全部启用的环境模板 ──
  app.get('/code-env/presets', { preHandler: app.authenticate }, async (req) => {
    const q = PRESET_LIST_QUERY.parse((req as any).query || {})
    const where: any = { enabled: true }
    if (q.language) where.language = q.language
    const presets = await app.prisma.codeEnvPreset.findMany({
      where,
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
    })
    return { items: presets }
  })

  // ── 根据节点主题让 AI 选一个最合适的 preset ──
  app.post('/code-env/select', { preHandler: app.authenticate }, async (req) => {
    const body = SELECT_PRESET_BODY.parse(req.body)
    const presets = await app.prisma.codeEnvPreset.findMany({
      where: { enabled: true },
      orderBy: [{ orderIndex: 'asc' }]
    })
    if (!presets.length) throw app.httpErrors.notFound('暂无可用的环境模板')

    // 没有 hint 时直接返回第一套
    if (!body.hint || body.hint.trim().length < 4) {
      return { preset: presets[0], reason: '默认选择第一个内置环境' }
    }

    // AI 选默认 preset
    const summary = presets.map((p) =>
      `- slug=${p.slug} / language=${p.language} / name=${p.name} / desc=${p.description} / tags=${(p.tags || []).join(',')} / topicHints=${(p.topicHints || []).join(',')}`
    ).join('\n')
    const messages = [
      {
        role: 'system' as const,
        content: [
          '你是 Kapibala 学习编程环境选择助手。我给你一份"学习节点主题摘要"和一组"可用环境模板"，请挑最合适的一个。',
          '',
          '只输出 JSON：{"slug":"chosen-preset-slug","reason":"中文一句话理由（30-80字）"}',
          '',
          '规则：',
          '- 优先匹配 language（如节点讲 Python 就选 python 系列）',
          '- 其次匹配 topicHints / tags（如「数据分析」匹配 python-data，「网页」匹配 html-playground）',
          '- 若无强匹配，倾向给一个通用入门环境（python-basic 或 js-browser）',
          '- slug 必须严格来自给定列表，不能编造'
        ].join('\n')
      },
      {
        role: 'user' as const,
        content: `【学习节点主题】\n${body.hint}\n\n【可用环境】\n${summary}`
      }
    ]
    try {
      const { text } = await routeChatResult(messages, undefined, 'chat')
      const parsed = parseJsonBlock<{ slug: string; reason: string }>(text)
      const chosen = presets.find((p) => p.slug === parsed?.slug) || presets[0]
      return { preset: chosen, reason: parsed?.reason || `根据节点主题匹配到 ${chosen.name}` }
    } catch {
      return { preset: presets[0], reason: 'AI 选环境失败，回退到默认环境' }
    }
  })

  // ── 代码执行：返回结构化结果或 forwardToClient 标记 ──
  app.post('/code-env/run', { preHandler: app.authenticate }, async (req) => {
    const body = RUN_CODE_BODY.parse(req.body)
    const lang = body.language.toLowerCase()

    if (BROWSER_RUNNABLE_LANGS.has(lang)) {
      const runnerMap: Record<string, string> = {
        python: 'browser-pyodide',
        javascript: 'browser-iframe-js',
        sql: 'browser-sqljs',
        html: 'browser-iframe-html'
      }
      return {
        forwardToClient: true,
        runner: runnerMap[lang] || 'browser',
        message: '该语言在浏览器内执行，前端会代为运行并展示输出'
      }
    }

    // 其它语言：交给可插拔的服务端执行器（默认 Piston）
    const executor = getCodeExecutor()
    const entryFile = { filename: 'main', content: body.code }
    const files = body.files && body.files.length ? body.files : [entryFile]
    const result = await executor.run({ language: lang, files, stdin: body.stdin })
    return {
      forwardToClient: false,
      runner: `server-sandbox:${result.provider}`,
      executed: result.executed,
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      compileOutput: result.compileOutput,
      timedOut: result.timedOut,
      message: result.message,
      hint: result.executed
        ? undefined
        : '若沙箱不可用，点「✦ AI 诊断」可让 AI 静态分析这段代码的预期输出与潜在问题。'
    }
  })

  // ── AI 错误分析：拿用户代码 + 错误输出 → 给出中文诊断 + 修复建议 ──
  app.post('/code-env/explain-error', { preHandler: app.authenticate }, async (req) => {
    const body = EXPLAIN_ERROR_BODY.parse(req.body)
    const messages = [
      {
        role: 'system' as const,
        content: [
          '你是 Kapibala 编程错误诊断助手。用户在学习中遇到了代码错误，请用中文给出清晰、可执行的诊断与修复建议。',
          '',
          '输出要求：',
          '- 使用 GFM Markdown',
          '- 结构：①一句话直答错误是什么 ②错误根因（带定位行/关键字） ③修复建议（必要时给出修正后的代码片段） ④如何避免类似错误',
          '- 字数 200-500 字',
          '- 不要重复抄写完整错误堆栈；仅引用关键行',
          '- 若错误信息看上去不是真的错误（例如 warning / deprecation），也明确说明'
        ].join('\n')
      },
      {
        role: 'user' as const,
        content: [
          `【语言】${body.language}`,
          body.nodeContext ? `【本节学习上下文】\n${body.nodeContext}` : '',
          '【用户代码】',
          '```' + body.language,
          body.code.slice(0, 6000),
          '```',
          '',
          '【错误输出】',
          body.errorOutput.slice(0, 6000)
        ].filter(Boolean).join('\n')
      }
    ]
    try {
      const { text } = await routeChatResult(messages, undefined, 'chat')
      return { explanation: text }
    } catch (err: any) {
      throw app.httpErrors.badGateway(`AI 诊断服务暂时不可用：${err?.message || '未知错误'}`)
    }
  })
}
