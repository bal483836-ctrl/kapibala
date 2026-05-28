// ─────────────────────────────────────────────────────────────
// 服务端代码执行器（右侧 IDE 的编译 / 服务端语言）
//
// 可插拔架构：定义 CodeExecutor 接口，目前提供两种实现
//   - PistonExecutor：调用 Piston 执行引擎（默认公共实例 emkc.org，免费无需密钥）
//       自建 Piston 后只需把 CODE_SANDBOX_URL 指过去即可。
//   - DisabledExecutor：CODE_SANDBOX_PROVIDER=none 时使用，返回 unsupported。
//
// 想换成 E2B / Riza / Modal / 自建 nsjail / Firecracker：实现同一个 CodeExecutor
// 接口并在 getCodeExecutor() 里分支即可，路由层无需改动。
// ─────────────────────────────────────────────────────────────

import { env } from '../config/index.js'

export type ExecFile = { filename: string; content: string }

export type ExecutionResult = {
  executed: boolean
  stdout: string
  stderr: string
  exitCode: number | null
  // compile 阶段（编译语言）单独暴露，方便前端区分编译错误 vs 运行错误
  compileOutput?: string
  timedOut?: boolean
  message?: string
  provider: string
}

export interface CodeExecutor {
  readonly name: string
  supports(language: string): boolean
  run(input: { language: string; files: ExecFile[]; stdin?: string }): Promise<ExecutionResult>
}

// 我们的 preset language → Piston language 名称
const PISTON_LANG_MAP: Record<string, string> = {
  cpp: 'c++',
  'c++': 'c++',
  c: 'c',
  java: 'java',
  go: 'go',
  golang: 'go',
  rust: 'rust',
  ruby: 'ruby',
  php: 'php',
  kotlin: 'kotlin',
  swift: 'swift',
  csharp: 'csharp',
  'c#': 'csharp',
  typescript: 'typescript',
  bash: 'bash',
  // python / javascript 正常在浏览器跑，这里也兜底支持
  python: 'python',
  javascript: 'javascript'
}

// 默认入口文件名（Piston 用第一个文件作为入口，但部分语言需要约定）
const DEFAULT_FILENAME: Record<string, string> = {
  'c++': 'main.cpp',
  c: 'main.c',
  java: 'Main.java',
  go: 'main.go',
  rust: 'main.rs',
  python: 'main.py',
  javascript: 'index.js',
  typescript: 'index.ts',
  ruby: 'main.rb',
  php: 'main.php'
}

class PistonExecutor implements CodeExecutor {
  readonly name = 'piston'
  private baseUrl: string
  private timeoutMs: number
  // language → 可用版本，懒加载缓存
  private versionCache = new Map<string, string>()
  private runtimesLoaded = false
  private runtimesPromise: Promise<void> | null = null

  constructor(baseUrl: string, timeoutMs: number) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.timeoutMs = timeoutMs
  }

  supports(language: string): boolean {
    return !!PISTON_LANG_MAP[language.toLowerCase()]
  }

  private async loadRuntimes(): Promise<void> {
    if (this.runtimesLoaded) return
    if (!this.runtimesPromise) {
      this.runtimesPromise = (async () => {
        const ctrl = new AbortController()
        const t = setTimeout(() => ctrl.abort(), this.timeoutMs)
        try {
          const res = await fetch(`${this.baseUrl}/runtimes`, { signal: ctrl.signal })
          if (!res.ok) throw new Error(`runtimes ${res.status}`)
          const list = (await res.json()) as Array<{ language: string; version: string; aliases?: string[] }>
          for (const rt of list) {
            // 同一语言保留最后一个（通常列表里靠后是较新版本；够用即可）
            this.versionCache.set(rt.language, rt.version)
            for (const a of rt.aliases || []) this.versionCache.set(a, rt.version)
          }
          this.runtimesLoaded = true
        } finally {
          clearTimeout(t)
        }
      })().catch((err) => {
        this.runtimesPromise = null
        throw err
      })
    }
    return this.runtimesPromise
  }

  async run(input: { language: string; files: ExecFile[]; stdin?: string }): Promise<ExecutionResult> {
    const lang = input.language.toLowerCase()
    const pistonLang = PISTON_LANG_MAP[lang]
    if (!pistonLang) {
      return {
        executed: false, stdout: '', stderr: '', exitCode: null, provider: this.name,
        message: `执行器不支持语言「${input.language}」`
      }
    }

    let version = '*'
    try {
      await this.loadRuntimes()
      version = this.versionCache.get(pistonLang) || this.versionCache.get(lang) || '*'
    } catch {
      // runtimes 拿不到（网络受限等）→ 用 * 尝试，失败再说
      version = '*'
    }

    // 组装文件：保证入口文件名合理
    const files = (input.files && input.files.length ? input.files : [{ filename: DEFAULT_FILENAME[pistonLang] || 'main.txt', content: '' }])
      .map((f) => ({ name: f.filename || DEFAULT_FILENAME[pistonLang] || 'main.txt', content: f.content }))

    const body = {
      language: pistonLang,
      version,
      files,
      stdin: input.stdin || '',
      compile_timeout: 10000,
      run_timeout: this.timeoutMs
    }

    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs + 5000)
    try {
      const res = await fetch(`${this.baseUrl}/execute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal
      })
      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        return {
          executed: false, stdout: '', stderr: '', exitCode: null, provider: this.name,
          message: `沙箱返回 ${res.status}：${errText.slice(0, 300)}`
        }
      }
      const data = (await res.json()) as any
      const runStage = data.run || {}
      const compileStage = data.compile || null
      return {
        executed: true,
        stdout: String(runStage.stdout || ''),
        stderr: String(runStage.stderr || ''),
        exitCode: typeof runStage.code === 'number' ? runStage.code : null,
        compileOutput: compileStage ? String(compileStage.stderr || compileStage.output || '') : undefined,
        provider: this.name
      }
    } catch (err: any) {
      const aborted = err?.name === 'AbortError'
      return {
        executed: false, stdout: '', stderr: '', exitCode: null, provider: this.name,
        timedOut: aborted,
        message: aborted
          ? '沙箱执行超时'
          : `沙箱连接失败：${err?.message || '未知错误'}（请检查 CODE_SANDBOX_URL 是否可达）`
      }
    }
  }
}

class DisabledExecutor implements CodeExecutor {
  readonly name = 'none'
  supports(): boolean { return false }
  async run(input: { language: string }): Promise<ExecutionResult> {
    return {
      executed: false, stdout: '', stderr: '', exitCode: null, provider: this.name,
      message: `语言「${input.language}」需要服务端沙箱，但本部署未启用（CODE_SANDBOX_PROVIDER=none）。`
    }
  }
}

let cached: CodeExecutor | null = null

export function getCodeExecutor(): CodeExecutor {
  if (cached) return cached
  if (env.CODE_SANDBOX_PROVIDER === 'piston') {
    cached = new PistonExecutor(env.CODE_SANDBOX_URL, env.CODE_SANDBOX_TIMEOUT_MS)
  } else {
    cached = new DisabledExecutor()
  }
  return cached
}
