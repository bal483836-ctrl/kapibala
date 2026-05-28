// ─────────────────────────────────────────────────────────────
// 学习节点测验 · 代码题客户端执行器
// - Python：Pyodide WASM（CDN 懒加载）
// - JavaScript：sandbox iframe，srcdoc 注入运行环境，postMessage 通信
// 输出比较：trim 后字符串严格相等
// ─────────────────────────────────────────────────────────────

export type TestCase = {
  input: string
  expectedOutput: string
  description?: string
  hidden?: boolean
}

export type TestResult = {
  index: number
  passed: boolean
  actualOutput: string
  error?: string
  hidden: boolean
  description?: string
}

const PYODIDE_VERSION = 'v0.26.4'
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VERSION}/full/`

let pyodidePromise: Promise<any> | null = null
let jsSandboxPromise: Promise<HTMLIFrameElement> | null = null
let sqlJsPromise: Promise<any> | null = null

const SQLJS_CDN = 'https://cdn.jsdelivr.net/npm/sql.js@1.13.0/dist/'

// sql.js（SQLite 编译进 WASM）懒加载，wasm 从 CDN 取
async function getSqlJs(): Promise<any> {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      const initSqlJs = (await import('sql.js')).default
      return await initSqlJs({ locateFile: (f: string) => `${SQLJS_CDN}${f}` })
    })().catch((err) => {
      sqlJsPromise = null
      throw err
    })
  }
  return sqlJsPromise
}

// 把一次 SQL 脚本执行结果格式化为对齐文本表格
function formatSqlResults(results: Array<{ columns: string[]; values: any[][] }>): string {
  if (!results.length) return '（执行成功，无结果集返回）'
  const blocks: string[] = []
  for (const res of results) {
    const cols = res.columns
    const rows = res.values.map((r) => r.map((c) => (c === null ? 'NULL' : String(c))))
    const widths = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i]?.length || 0)))
    const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+'
    const fmtRow = (cells: string[]) => '| ' + cells.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |'
    blocks.push([sep, fmtRow(cols), sep, ...rows.map(fmtRow), sep, `(${rows.length} 行)`].join('\n'))
  }
  return blocks.join('\n\n')
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`)
    if (existing) { resolve(); return }
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error(`加载脚本失败：${src}`))
    document.head.appendChild(s)
  })
}

async function getPyodide(): Promise<any> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      if (!(window as any).loadPyodide) {
        await loadScriptOnce(`${PYODIDE_BASE}pyodide.js`)
      }
      const pyodide = await (window as any).loadPyodide({ indexURL: PYODIDE_BASE })
      // 预加载 stdout 重定向辅助
      pyodide.runPython([
        'import io, sys',
        '_kpbl_stdout = io.StringIO()',
        '_kpbl_orig_stdout = sys.stdout',
        '',
        'def _kpbl_reset_stdout():',
        '    global _kpbl_stdout',
        '    _kpbl_stdout = io.StringIO()',
        '    sys.stdout = _kpbl_stdout',
        '',
        'def _kpbl_pop_stdout():',
        '    sys.stdout = _kpbl_orig_stdout',
        '    return _kpbl_stdout.getvalue()'
      ].join('\n'))
      return pyodide
    })().catch((err) => {
      pyodidePromise = null
      throw err
    })
  }
  return pyodidePromise
}

async function getJsSandbox(): Promise<HTMLIFrameElement> {
  if (!jsSandboxPromise) {
    jsSandboxPromise = new Promise<HTMLIFrameElement>((resolve, reject) => {
      const iframe = document.createElement('iframe')
      iframe.sandbox.add('allow-scripts')
      iframe.setAttribute('aria-hidden', 'true')
      iframe.style.position = 'absolute'
      iframe.style.width = '0'
      iframe.style.height = '0'
      iframe.style.border = '0'
      iframe.style.left = '-9999px'
      iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<script>
(function() {
  function safeStringify(v) {
    if (v === undefined) return ''
    if (typeof v === 'string') return v
    try { return JSON.stringify(v) } catch (_e) { try { return String(v) } catch (_e2) { return '' } }
  }
  window.addEventListener('message', function(ev) {
    var data = ev.data || {}
    if (data.type !== 'KPBL_RUN_JS') return
    var reqId = data.reqId
    var userCode = data.userCode || ''
    var input = data.input || ''
    var stdout = ''
    var origLog = console.log
    var origErr = console.error
    console.log = function() {
      for (var i = 0; i < arguments.length; i++) {
        stdout += (i > 0 ? ' ' : '') + safeStringify(arguments[i])
      }
      stdout += '\\n'
    }
    console.error = console.log
    var result = { type: 'KPBL_RUN_JS_RESULT', reqId: reqId, actualOutput: '', error: undefined }
    try {
      var f = new Function('"use strict";\\n' + userCode + '\\n;\\n' + input + '\\n')
      var ret = f()
      var trimmed = stdout.replace(/\\s+$/, '')
      if (trimmed === '' && ret !== undefined) {
        result.actualOutput = safeStringify(ret).replace(/\\s+$/, '')
      } else {
        result.actualOutput = trimmed
      }
    } catch (err) {
      result.error = String(err && err.message ? err.message : err).slice(0, 800)
    } finally {
      console.log = origLog
      console.error = origErr
    }
    parent.postMessage(result, '*')
  })
  parent.postMessage({ type: 'KPBL_JS_SANDBOX_READY' }, '*')
})()
<\/script>
</body></html>`
      const handler = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow) return
        if (!ev.data || ev.data.type !== 'KPBL_JS_SANDBOX_READY') return
        window.removeEventListener('message', handler)
        resolve(iframe)
      }
      window.addEventListener('message', handler)
      iframe.addEventListener('error', () => reject(new Error('JS sandbox iframe 加载失败')))
      document.body.appendChild(iframe)
      // 兜底：8 秒还没 ready 就报错
      setTimeout(() => {
        window.removeEventListener('message', handler)
        reject(new Error('JS sandbox iframe 初始化超时'))
      }, 8000)
    }).catch((err) => {
      jsSandboxPromise = null
      throw err
    })
  }
  return jsSandboxPromise
}

function isPythonExpression(input: string): boolean {
  const t = input.trim()
  if (!t) return false
  // 多行 / 含 print / 含赋值 / 关键字开头 → 当作语句执行
  if (t.includes('\n')) return false
  if (/(^|[\s;])(print|import|from|def|class|for|while|if|elif|else|try|except|with|return|raise|pass)\b/.test(t)) return false
  if (/[^=!<>]=[^=]/.test(t)) return false
  return true
}

function isJsExpression(input: string): boolean {
  const t = input.trim()
  if (!t) return false
  if (t.includes('\n')) return false
  if (/(^|[\s;])(console\.|return|var|let|const|function|class|for|while|if|else|try|throw)\b/.test(t)) return false
  if (/[^=!<>]=[^=>]/.test(t)) return false
  return true
}

async function runPythonOne(userCode: string, input: string, timeoutMs: number): Promise<{ output: string; error?: string }> {
  const py = await getPyodide()
  // 给 pyodide 加超时保护：用 Promise.race
  const exec = (async () => {
    py.runPython('_kpbl_reset_stdout()')
    try {
      py.runPython(userCode)
      const wrapped = isPythonExpression(input) ? `print(${input})` : input
      py.runPython(wrapped)
      const out = py.runPython('_kpbl_pop_stdout()') as unknown as string
      return { output: String(out || '').replace(/\s+$/, '') }
    } catch (err: any) {
      try { py.runPython('_kpbl_pop_stdout()') } catch { /* ignore */ }
      return { output: '', error: String(err?.message || err || '执行失败').slice(0, 800) }
    }
  })()
  return Promise.race([
    exec,
    new Promise<{ output: string; error: string }>((resolve) => setTimeout(() => resolve({ output: '', error: '执行超时' }), timeoutMs))
  ])
}

async function runJsOne(userCode: string, input: string, timeoutMs: number): Promise<{ output: string; error?: string }> {
  const iframe = await getJsSandbox()
  const finalInput = isJsExpression(input) ? `console.log(${input})` : input
  const reqId = Math.random().toString(36).slice(2)
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      window.removeEventListener('message', handler)
      resolve({ output: '', error: '执行超时' })
    }, timeoutMs)
    const handler = (ev: MessageEvent) => {
      if (ev.source !== iframe.contentWindow) return
      if (!ev.data || ev.data.type !== 'KPBL_RUN_JS_RESULT' || ev.data.reqId !== reqId) return
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', handler)
      resolve({
        output: String(ev.data.actualOutput || '').replace(/\s+$/, ''),
        error: ev.data.error ? String(ev.data.error) : undefined
      })
    }
    window.addEventListener('message', handler)
    iframe.contentWindow?.postMessage({ type: 'KPBL_RUN_JS', reqId, userCode, input: finalInput }, '*')
  })
}

function normalizeOutput(s: string): string {
  return (s || '').replace(/\r\n/g, '\n').replace(/\s+$/g, '').trim()
}

export async function runCodeTests(opts: {
  language: 'python' | 'javascript'
  code: string
  testCases: TestCase[]
  timeoutMsPerCase?: number
  onProgress?: (i: number, result: TestResult) => void
}): Promise<TestResult[]> {
  const { language, code, testCases, timeoutMsPerCase = 5000, onProgress } = opts
  const out: TestResult[] = []
  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i]
    let exec: { output: string; error?: string }
    try {
      if (language === 'python') {
        exec = await runPythonOne(code, tc.input, timeoutMsPerCase)
      } else if (language === 'javascript') {
        exec = await runJsOne(code, tc.input, timeoutMsPerCase)
      } else {
        exec = { output: '', error: `不支持的语言：${language}` }
      }
    } catch (err: any) {
      exec = { output: '', error: String(err?.message || err || '运行时错误').slice(0, 500) }
    }
    const actual = normalizeOutput(exec.output)
    const expected = normalizeOutput(tc.expectedOutput)
    const result: TestResult = {
      index: i,
      passed: !exec.error && actual === expected,
      actualOutput: actual,
      error: exec.error,
      hidden: !!tc.hidden,
      description: tc.description
    }
    out.push(result)
    onProgress?.(i, result)
  }
  return out
}

// 主动预热：用户进入测验时调用，让 Pyodide / iframe 提前加载
export async function warmupRuntime(language: 'python' | 'javascript'): Promise<void> {
  try {
    if (language === 'python') { await getPyodide() }
    else if (language === 'javascript') { await getJsSandbox() }
  } catch { /* swallow — 失败也不阻塞用户 */ }
}

// ── 纯执行（无 test case 比较），供右侧 IDE 编程环境使用 ──
// 返回 stdout（包括用户 print/console.log）、stderr（错误信息）、超时标记
export type ExecResult = { stdout: string; stderr: string; timedOut: boolean }

export async function executeRawCode(opts: {
  language: 'python' | 'javascript' | 'sql'
  code: string
  timeoutMs?: number
}): Promise<ExecResult> {
  const { language, code, timeoutMs = 10000 } = opts
  if (language === 'sql') {
    try {
      const SQL = await getSqlJs()
      const db = new SQL.Database()
      try {
        const results = db.exec(code)
        return { stdout: formatSqlResults(results), stderr: '', timedOut: false }
      } finally {
        db.close()
      }
    } catch (err: any) {
      return { stdout: '', stderr: String(err?.message || err || 'SQL 执行失败').slice(0, 4000), timedOut: false }
    }
  }
  if (language === 'python') {
    const py = await getPyodide()
    const exec = (async () => {
      py.runPython('_kpbl_reset_stdout()')
      try {
        py.runPython(code)
        const out = py.runPython('_kpbl_pop_stdout()') as unknown as string
        return { stdout: String(out || ''), stderr: '', timedOut: false } as ExecResult
      } catch (err: any) {
        try { py.runPython('_kpbl_pop_stdout()') } catch { /* ignore */ }
        return { stdout: '', stderr: String(err?.message || err || '执行失败').slice(0, 4000), timedOut: false } as ExecResult
      }
    })()
    return Promise.race([
      exec,
      new Promise<ExecResult>((resolve) => setTimeout(() => resolve({ stdout: '', stderr: '执行超时（10s）', timedOut: true }), timeoutMs))
    ])
  }
  if (language === 'javascript') {
    const iframe = await getJsSandbox()
    const reqId = Math.random().toString(36).slice(2)
    return new Promise<ExecResult>((resolve) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        window.removeEventListener('message', handler)
        resolve({ stdout: '', stderr: '执行超时（10s）', timedOut: true })
      }, timeoutMs)
      const handler = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow) return
        if (!ev.data || ev.data.type !== 'KPBL_RUN_JS_RESULT' || ev.data.reqId !== reqId) return
        if (settled) return
        settled = true
        clearTimeout(timer)
        window.removeEventListener('message', handler)
        resolve({
          stdout: String(ev.data.actualOutput || ''),
          stderr: ev.data.error ? String(ev.data.error) : '',
          timedOut: false
        })
      }
      window.addEventListener('message', handler)
      iframe.contentWindow?.postMessage({ type: 'KPBL_RUN_JS', reqId, userCode: code, input: '' }, '*')
    })
  }
  return { stdout: '', stderr: `不支持的浏览器内执行语言：${language}`, timedOut: false }
}
