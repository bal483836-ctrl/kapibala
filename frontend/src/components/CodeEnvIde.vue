<!-- 中文：学习页右侧代码 IDE 环境。支持多语言预设、运行、输出与 AI 错误解析。 -->
<template>
  <div v-if="open" class="code-ide-shell">
    <!-- 顶部条 -->
    <div class="code-ide-topbar">
      <div class="code-ide-title">
        <span class="code-ide-title-icon">{{ activePreset?.iconEmoji || '💻' }}</span>
        <select class="code-ide-preset-select" :value="activePreset?.slug || ''" @change="onPresetChange(($event.target as HTMLSelectElement).value)">
          <option v-for="p in presets" :key="p.id" :value="p.slug">{{ p.name }}</option>
        </select>
        <span v-if="presetReason" class="code-ide-preset-reason">{{ presetReason }}</span>
      </div>
      <div class="code-ide-actions">
        <button class="code-ide-btn primary" :disabled="running || !activeFile" @click="runActiveCode">
          <span v-if="running">运行中…</span>
          <span v-else>▶ 运行</span>
        </button>
        <button class="code-ide-btn ghost" :disabled="commenting || !activeFile" @click="addAiComments">{{ commenting ? '注释中…' : '✦ AI 注释' }}</button>
        <button class="code-ide-btn ghost" :disabled="!latestStderr && !latestStdout" @click="askAiAboutOutput">✦ AI 诊断</button>
        <button class="code-ide-btn close" @click="$emit('close')" title="收起编辑器">✕</button>
      </div>
    </div>

    <!-- 文件 Tab -->
    <div v-if="files.length" class="code-ide-tabs">
      <div
        v-for="(f, i) in files"
        :key="f.filename + i"
        class="code-ide-tab"
        :class="{ 'is-active': i === activeFileIndex }"
        @click="activeFileIndex = i"
      >{{ f.filename }}</div>
      <button class="code-ide-tab-add" title="新建文件" @click="addBlankFile">＋</button>
    </div>

    <!-- Monaco 容器 + 输出区分屏 -->
    <div class="code-ide-body">
      <div class="code-ide-editor-wrap">
        <div v-if="monacoLoading" class="code-ide-monaco-loading">
          <span class="code-ide-monaco-loading-spinner"></span>
          首次使用，正在加载 Monaco 编辑器（约 700KB，仅本次下载）…
        </div>
        <div v-else-if="monacoError" class="code-ide-monaco-error">
          编辑器加载失败：{{ monacoError }}
          <button class="code-ide-btn ghost" @click="reloadMonaco">重试</button>
        </div>
        <div v-show="!monacoLoading && !monacoError" ref="editorRoot" class="code-ide-monaco"></div>
      </div>

      <div class="code-ide-output">
        <div class="code-ide-output-tabs">
          <button class="code-ide-output-tab" :class="{ 'is-active': outputView === 'console' }" @click="outputView = 'console'">输出</button>
          <button v-if="isPreviewable" class="code-ide-output-tab" :class="{ 'is-active': outputView === 'preview' }" @click="outputView = 'preview'">预览</button>
          <button v-if="aiExplanation" class="code-ide-output-tab" :class="{ 'is-active': outputView === 'ai' }" @click="outputView = 'ai'">AI 诊断</button>
        </div>
        <div v-if="outputView === 'console'" class="code-ide-output-pane">
          <div v-if="!latestStdout && !latestStderr && !runMessage" class="code-ide-output-empty">点「运行」执行当前文件代码</div>
          <pre v-if="latestStdout" class="code-ide-output-stdout">{{ latestStdout }}</pre>
          <pre v-if="latestStderr" class="code-ide-output-stderr">{{ latestStderr }}</pre>
          <div v-if="runMessage" class="code-ide-output-message">{{ runMessage }}</div>
        </div>
        <div v-else-if="outputView === 'preview'" class="code-ide-output-pane">
          <iframe
            ref="previewIframe"
            class="code-ide-preview-iframe"
            sandbox="allow-scripts allow-pointer-lock"
            :srcdoc="previewHtml"
          ></iframe>
        </div>
        <div v-else-if="outputView === 'ai'" class="code-ide-output-pane code-ide-ai-pane">
          <div v-if="aiLoading" class="code-ide-output-empty">AI 正在诊断…</div>
          <MarkdownText v-else-if="aiExplanation" :markdown="aiExplanation" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { CodeEnvApi, type CodeEnvPreset } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'
import MarkdownText from '@/components/MarkdownText.vue'

const props = defineProps<{
  open: boolean
  nodeId?: string
  nodeContext?: string
  // 当从测验/项目跳过来时，外部传入的初始代码 + 语言
  initialFiles?: Array<{ filename: string; content: string }>
  initialLanguage?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const ui = useUiStore()
const monacoTheme = computed(() => (ui.themeMode === 'light' ? 'vs' : 'vs-dark'))
const editorRoot = ref<HTMLElement | null>(null)
const previewIframe = ref<HTMLIFrameElement | null>(null)

const presets = ref<CodeEnvPreset[]>([])
const activePreset = ref<CodeEnvPreset | null>(null)
const presetReason = ref('')

const files = ref<Array<{ filename: string; content: string }>>([])
const activeFileIndex = ref(0)
const activeFile = computed(() => files.value[activeFileIndex.value] || null)

const monacoLoading = ref(false)
const monacoError = ref('')
let monacoInstance: any = null
let editorInstance: any = null
const modelByFile = new Map<string, any>()

const running = ref(false)
const latestStdout = ref('')
const latestStderr = ref('')
const runMessage = ref('')
const outputView = ref<'console' | 'preview' | 'ai'>('console')

const aiExplanation = ref('')
const aiLoading = ref(false)
const commenting = ref(false)

// ── 多文件持久化（按 节点 + preset 维度存 localStorage） ──
function storageKey(): string | null {
  if (!activePreset.value) return null
  return `kpbl-ide:${props.nodeId || 'global'}:${activePreset.value.slug}`
}
function persistFiles() {
  const key = storageKey()
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify({ files: files.value, savedAt: Date.now() }))
  } catch { /* 配额满等忽略 */ }
}
function loadPersistedFiles(): Array<{ filename: string; content: string }> | null {
  const key = storageKey()
  if (!key) return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.files) && parsed.files.length) {
      return parsed.files.filter((f: any) => typeof f?.filename === 'string' && typeof f?.content === 'string')
    }
  } catch { /* ignore */ }
  return null
}

const isPreviewable = computed(() => {
  const lang = activePreset.value?.language
  if (lang !== 'html') return false
  return files.value.some((f) => f.filename.toLowerCase().endsWith('.html'))
})
const previewHtml = computed(() => {
  if (!isPreviewable.value) return ''
  // 简单合并：把 index.html 主体替换内联引用的 css/js（仅按文件名匹配）
  const main = files.value.find((f) => f.filename.toLowerCase() === 'index.html') || files.value.find((f) => f.filename.toLowerCase().endsWith('.html'))
  if (!main) return ''
  let html = main.content
  for (const f of files.value) {
    if (f === main) continue
    if (f.filename.toLowerCase().endsWith('.css')) {
      html = html.replace(new RegExp(`<link[^>]+href=["']${f.filename}["'][^>]*>`, 'i'), '<style>' + f.content + '</sty' + 'le>')
    } else if (f.filename.toLowerCase().endsWith('.js')) {
      const openTag = '<scr' + 'ipt'
      const closeTag = '</scr' + 'ipt>'
      html = html.replace(new RegExp(`<scr` + `ipt[^>]+src=["']${f.filename}["'][^>]*>\\s*</scr` + `ipt>`, 'i'), `${openTag}>${f.content}${closeTag}`)
    }
  }
  return html
})

function monacoLangFor(presetLang: string, filename: string): string {
  const fl = filename.toLowerCase()
  if (fl.endsWith('.py')) return 'python'
  if (fl.endsWith('.js')) return 'javascript'
  if (fl.endsWith('.ts')) return 'typescript'
  if (fl.endsWith('.html') || fl.endsWith('.htm')) return 'html'
  if (fl.endsWith('.css')) return 'css'
  if (fl.endsWith('.sql')) return 'sql'
  if (fl.endsWith('.cpp') || fl.endsWith('.cc') || fl.endsWith('.cxx') || fl.endsWith('.h')) return 'cpp'
  if (fl.endsWith('.java')) return 'java'
  if (fl.endsWith('.go')) return 'go'
  if (fl.endsWith('.rs')) return 'rust'
  if (fl.endsWith('.json')) return 'json'
  if (fl.endsWith('.md')) return 'markdown'
  // fallback：按 preset language
  const map: Record<string, string> = {
    python: 'python', javascript: 'javascript', typescript: 'typescript',
    html: 'html', css: 'css', sql: 'sql', cpp: 'cpp', java: 'java',
    go: 'go', rust: 'rust'
  }
  return map[presetLang] || 'plaintext'
}

async function loadMonaco() {
  monacoLoading.value = true
  monacoError.value = ''
  try {
    const loaderMod: any = await import('@monaco-editor/loader')
    const loader = loaderMod.default || loaderMod
    monacoInstance = await loader.init()
    monacoLoading.value = false
    await nextTick()
    mountEditor()
  } catch (err: any) {
    monacoError.value = err?.message || 'Monaco 加载失败'
    monacoLoading.value = false
  }
}

function reloadMonaco() {
  monacoInstance = null
  loadMonaco().catch(() => undefined)
}

function mountEditor() {
  if (!monacoInstance || !editorRoot.value) return
  if (editorInstance) return
  editorInstance = monacoInstance.editor.create(editorRoot.value, {
    value: activeFile.value?.content || '',
    language: activeFile.value ? monacoLangFor(activePreset.value?.language || 'plaintext', activeFile.value.filename) : 'plaintext',
    theme: monacoTheme.value,
    fontSize: 13,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    automaticLayout: true,
    tabSize: 4,
    wordWrap: 'on'
  })
  // 内容变更同步回 files 数组
  editorInstance.onDidChangeModelContent(() => {
    const f = activeFile.value
    if (!f) return
    f.content = editorInstance.getValue()
  })
  // 为每个文件预建 model
  syncEditorModelForActiveFile()
}

function syncEditorModelForActiveFile() {
  if (!monacoInstance || !editorInstance) return
  const f = activeFile.value
  if (!f) return
  const key = f.filename
  let model = modelByFile.get(key)
  const lang = monacoLangFor(activePreset.value?.language || 'plaintext', f.filename)
  if (!model) {
    model = monacoInstance.editor.createModel(f.content || '', lang)
    modelByFile.set(key, model)
  } else {
    // 若编辑器内容已被外部修改，覆盖 model 内容
    if (model.getValue() !== f.content) model.setValue(f.content)
    monacoInstance.editor.setModelLanguage(model, lang)
  }
  editorInstance.setModel(model)
}

watch(activeFileIndex, () => {
  if (editorInstance) syncEditorModelForActiveFile()
})

// 用户切换日夜主题 → Monaco 同步切换主题
watch(monacoTheme, (theme) => {
  if (monacoInstance) monacoInstance.editor.setTheme(theme)
})

// 文件内容变更 → 防抖持久化
let persistTimer: ReturnType<typeof setTimeout> | null = null
watch(files, () => {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(persistFiles, 600)
}, { deep: true })

watch(() => activePreset.value?.id, () => {
  // 切 preset 时清理旧 model
  for (const m of modelByFile.values()) m.dispose?.()
  modelByFile.clear()
  if (editorInstance && activeFile.value) syncEditorModelForActiveFile()
})

async function loadPresetsAndPickDefault() {
  try {
    const list = await CodeEnvApi.listPresets()
    presets.value = list.items
    if (!presets.value.length) return
    // AI 选默认
    if (props.nodeContext) {
      try {
        const r = await CodeEnvApi.selectPreset({ nodeId: props.nodeId, hint: props.nodeContext })
        applyPreset(r.preset, r.reason)
        return
      } catch { /* fallback to first */ }
    }
    applyPreset(presets.value[0], '默认环境')
  } catch (err: any) {
    ui.toast(err?.message || '环境模板加载失败', 'error')
  }
}

function applyPreset(p: CodeEnvPreset, reason: string) {
  activePreset.value = p
  presetReason.value = reason || ''
  // 优先级：外部 initialFiles（测验/生成跳转） > 本地持久化草稿 > preset starter
  if (props.initialFiles && props.initialFiles.length) {
    files.value = props.initialFiles.map((f) => ({ ...f }))
  } else {
    const persisted = loadPersistedFiles()
    if (persisted && persisted.length) {
      files.value = persisted.map((f) => ({ ...f }))
      presetReason.value = (reason ? reason + ' · ' : '') + '已恢复你上次的草稿'
    } else {
      files.value = (p.starterFiles || []).map((f: any) => ({ filename: String(f.filename), content: String(f.content || '') }))
    }
  }
  activeFileIndex.value = 0
  latestStdout.value = ''
  latestStderr.value = ''
  runMessage.value = ''
  aiExplanation.value = ''
  outputView.value = 'console'
  if (editorInstance && activeFile.value) syncEditorModelForActiveFile()
}

function onPresetChange(slug: string) {
  const p = presets.value.find((x) => x.slug === slug)
  if (p) applyPreset(p, '已切换到该环境')
}

function addBlankFile() {
  const lang = activePreset.value?.language || 'text'
  const ext: Record<string, string> = { python: 'py', javascript: 'js', typescript: 'ts', html: 'html', css: 'css', sql: 'sql', cpp: 'cpp', java: 'java', go: 'go', rust: 'rs' }
  const ex = ext[lang] || 'txt'
  let n = 1
  let name = `untitled-${n}.${ex}`
  while (files.value.some((f) => f.filename === name)) { n += 1; name = `untitled-${n}.${ex}` }
  files.value.push({ filename: name, content: '' })
  activeFileIndex.value = files.value.length - 1
}

async function runActiveCode() {
  const f = activeFile.value
  const preset = activePreset.value
  if (!f || !preset) return
  running.value = true
  latestStdout.value = ''
  latestStderr.value = ''
  runMessage.value = ''
  outputView.value = isPreviewable.value ? 'preview' : 'console'
  try {
    const decision = await CodeEnvApi.run({
      language: preset.language,
      code: f.content,
      files: files.value.length > 1 ? files.value : undefined,
      nodeId: props.nodeId
    })
    if (decision.forwardToClient) {
      // 浏览器内执行
      if (preset.language === 'python' || preset.language === 'javascript' || preset.language === 'sql') {
        const { executeRawCode } = await import('@/utils/quiz-runner')
        const r = await executeRawCode({ language: preset.language as any, code: f.content })
        latestStdout.value = r.stdout
        latestStderr.value = r.stderr
        outputView.value = 'console'
      } else if (preset.language === 'html') {
        // HTML 走预览，不需要 console 执行
        outputView.value = 'preview'
      } else {
        runMessage.value = `runner=${decision.runner} 暂未实现对应客户端执行`
      }
    } else {
      latestStdout.value = decision.stdout || ''
      // 编译错误优先拼进 stderr 展示
      const errParts = [decision.compileOutput, decision.stderr].filter((x) => x && x.trim())
      latestStderr.value = errParts.join('\n')
      const meta: string[] = []
      if (decision.executed && typeof decision.exitCode === 'number') meta.push(`退出码：${decision.exitCode}`)
      if (decision.timedOut) meta.push('执行超时')
      runMessage.value = [decision.message, meta.join(' · '), decision.hint].filter(Boolean).join('\n\n')
      outputView.value = 'console'
    }
  } catch (err: any) {
    latestStderr.value = String(err?.message || err || '运行失败')
  } finally {
    running.value = false
  }
}

async function askAiAboutOutput() {
  const f = activeFile.value
  const preset = activePreset.value
  if (!f || !preset) return
  const err = latestStderr.value || latestStdout.value
  if (!err.trim()) {
    ui.toast('还没有运行输出，先点「运行」', 'info')
    return
  }
  aiLoading.value = true
  outputView.value = 'ai'
  aiExplanation.value = ''
  try {
    const r = await CodeEnvApi.explainError({
      language: preset.language,
      code: f.content,
      errorOutput: err,
      nodeContext: props.nodeContext
    })
    aiExplanation.value = r.explanation
  } catch (e: any) {
    aiExplanation.value = `**AI 诊断失败**：${e?.message || '未知错误'}`
  } finally {
    aiLoading.value = false
  }
}

// ── AI 行内注释：给当前文件代码加中文注释后替换 ──
async function addAiComments() {
  const f = activeFile.value
  const preset = activePreset.value
  if (!f || !preset || commenting.value) return
  if (!f.content.trim()) { ui.toast('当前文件是空的', 'info'); return }
  commenting.value = true
  try {
    const { AiApi } = await import('@/api/endpoints')
    const messages = [
      {
        role: 'system' as const,
        content: [
          '你是代码注释助手。给用户的代码补充清晰、简洁的中文行内注释，帮助学习者理解。',
          '严格要求：',
          '- 只输出加了注释后的完整代码，放在一个 ```' + preset.language + ' 代码块里',
          '- 不要改变任何代码逻辑、不要重命名变量、不要增删功能代码',
          '- 注释要解释「为什么 / 这步在做什么」，不要逐字翻译语法',
          '- 关键行上方或行尾加注释即可，不要每行都加'
        ].join('\n')
      },
      {
        role: 'user' as const,
        content: '```' + preset.language + '\n' + f.content.slice(0, 8000) + '\n```'
      }
    ]
    const res = await AiApi.chat(messages, undefined, 'chat')
    const text = res?.text || ''
    const fence = text.match(/```[a-zA-Z+]*\s*([\s\S]*?)```/)
    const commented = (fence ? fence[1] : text).trim()
    if (!commented) { ui.toast('AI 没有返回有效代码', 'error'); return }
    f.content = commented
    // 同步到 Monaco model
    const model = modelByFile.get(f.filename)
    if (model && model.getValue() !== commented) model.setValue(commented)
    ui.toast('已为当前文件加上 AI 注释', 'success')
  } catch (err: any) {
    ui.toast(err?.message || 'AI 注释失败', 'error')
  } finally {
    commenting.value = false
  }
}

// 监听 props.open 变化：首次打开时加载 monaco + presets
watch(() => props.open, (isOpen) => {
  if (!isOpen) return
  loadPresetsAndPickDefault().catch(() => undefined)
  if (!monacoInstance) loadMonaco().catch(() => undefined)
  else nextTick().then(() => { if (!editorInstance) mountEditor() })
}, { immediate: true })

// 外部传入 initialFiles 变化时（测验/项目跳转新代码）→ 替换文件
watch(() => props.initialFiles, (next) => {
  if (!props.open || !next || !next.length) return
  files.value = next.map((f) => ({ ...f }))
  activeFileIndex.value = 0
  if (editorInstance) syncEditorModelForActiveFile()
})

onBeforeUnmount(() => {
  try { editorInstance?.dispose?.() } catch { /* ignore */ }
  for (const m of modelByFile.values()) { try { m.dispose?.() } catch { /* ignore */ } }
  modelByFile.clear()
  editorInstance = null
})

defineExpose({
  // 给外部（CapybaraAssistant / quiz 跳转）插入代码
  loadFiles(filesIn: Array<{ filename: string; content: string }>, language?: string) {
    if (filesIn?.length) {
      files.value = filesIn.map((f) => ({ ...f }))
      activeFileIndex.value = 0
      if (language && presets.value.length) {
        const match = presets.value.find((p) => p.language === language)
        if (match) activePreset.value = match
      }
      if (editorInstance) syncEditorModelForActiveFile()
    }
  },
  insertSnippetAtCursor(snippet: string) {
    if (!editorInstance) return
    const sel = editorInstance.getSelection()
    if (!sel) return
    editorInstance.executeEdits('ai-insert', [{ range: sel, text: snippet, forceMoveMarkers: true }])
    editorInstance.focus()
  }
})
</script>

<style scoped>
/* 主题感知：所有面板色用 CSS 变量，Monaco 编辑器主题由 JS 切换 vs / vs-dark */
.code-ide-shell {
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  width: min(720px, 55vw);
  background: var(--bg);
  border-left: 0.5px solid var(--bd);
  display: flex;
  flex-direction: column;
  z-index: 1000;
  box-shadow: var(--overlay-shadow, -8px 0 24px rgba(0,0,0,0.35));
  animation: code-ide-slide-in 0.22s ease-out;
}
@keyframes code-ide-slide-in {
  from { transform: translateX(40px); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}
.code-ide-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 0.5px solid var(--bd);
  background: var(--s1);
  flex: none;
}
.code-ide-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
.code-ide-title-icon { font-size: 20px; }
.code-ide-preset-select {
  background: var(--s2);
  color: var(--tx);
  border: 0.5px solid var(--bd2);
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12.5px;
  outline: none;
}
.code-ide-preset-reason {
  font-size: 11px;
  color: var(--tx3);
  margin-left: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}
.code-ide-actions { display: flex; gap: 6px; flex: none; }
.code-ide-btn {
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 6px;
  cursor: pointer;
  border: 0.5px solid var(--bd2);
  background: var(--s2);
  color: var(--tx);
  transition: background 0.15s, border-color 0.15s;
}
.code-ide-btn:hover:not(:disabled) { background: var(--s3); border-color: var(--bd3); }
.code-ide-btn.primary { background: var(--amber); border-color: var(--amber); color: var(--primary-contrast, #fff); }
.code-ide-btn.primary:hover:not(:disabled) { background: var(--al); border-color: var(--al); }
.code-ide-btn.ghost { background: transparent; }
.code-ide-btn.close { background: transparent; border-color: transparent; font-size: 14px; padding: 4px 9px; color: var(--tx2); }
.code-ide-btn.close:hover:not(:disabled) { color: var(--tx); background: var(--s2); }
.code-ide-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.code-ide-tabs {
  display: flex;
  gap: 0;
  padding: 0 10px;
  border-bottom: 0.5px solid var(--bd);
  background: var(--s2);
  flex: none;
  overflow-x: auto;
}
.code-ide-tab {
  padding: 6px 12px;
  font-size: 12px;
  color: var(--tx3);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  white-space: nowrap;
  font-family: 'JetBrains Mono', monospace;
}
.code-ide-tab.is-active { color: var(--tx); border-bottom-color: var(--amber); background: var(--s1); }
.code-ide-tab:hover { color: var(--tx2); }
.code-ide-tab-add {
  background: none;
  border: none;
  color: var(--tx3);
  cursor: pointer;
  padding: 6px 10px;
  font-size: 14px;
}
.code-ide-tab-add:hover { color: var(--amber); }

.code-ide-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.code-ide-editor-wrap {
  flex: 1 1 60%;
  position: relative;
  min-height: 200px;
}
/* Monaco 自带 vs/vs-dark 主题决定背景，这里不强制覆盖 */
.code-ide-monaco { width: 100%; height: 100%; }
.code-ide-monaco-loading, .code-ide-monaco-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 100%;
  color: var(--tx2);
  font-size: 12.5px;
  padding: 24px;
  text-align: center;
  background: var(--s1);
}
.code-ide-monaco-loading-spinner {
  width: 14px; height: 14px;
  border: 2px solid var(--ad);
  border-top-color: var(--amber);
  border-radius: 50%;
  animation: code-ide-spin 0.9s linear infinite;
}
@keyframes code-ide-spin { to { transform: rotate(360deg); } }

.code-ide-output {
  flex: 0 0 40%;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  border-top: 0.5px solid var(--bd);
  background: var(--s1);
}
.code-ide-output-tabs {
  display: flex;
  gap: 0;
  border-bottom: 0.5px solid var(--bd);
  background: var(--s2);
  padding: 0 10px;
  flex: none;
}
.code-ide-output-tab {
  background: none;
  border: none;
  color: var(--tx3);
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
}
.code-ide-output-tab.is-active { color: var(--tx); border-bottom-color: var(--amber); background: var(--s1); }
.code-ide-output-pane {
  flex: 1;
  overflow: auto;
  padding: 10px 14px;
  font-family: 'JetBrains Mono', monospace;
  font-size: 12px;
  color: var(--tx);
}
.code-ide-output-empty { color: var(--tx3); font-style: italic; }
.code-ide-output-stdout { white-space: pre-wrap; margin: 0 0 6px; color: var(--green, #5bab6e); }
.code-ide-output-stderr { white-space: pre-wrap; margin: 0 0 6px; color: var(--red, #e05555); }
.code-ide-output-message {
  margin-top: 8px;
  padding: 8px 10px;
  font-family: inherit;
  font-size: 11.5px;
  background: var(--ad);
  color: var(--amber);
  border-radius: 6px;
  white-space: pre-wrap;
}
.code-ide-preview-iframe { width: 100%; height: 100%; border: 0; background: #fff; }
.code-ide-ai-pane :deep(.md-text) { color: var(--tx); }
</style>
