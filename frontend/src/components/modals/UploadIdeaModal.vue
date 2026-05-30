<!-- 中文：Idea 上传弹窗。引导填写 Idea 元信息、上传代码、配置容器运行参数。 -->
<script setup lang="ts">
import { ref, computed } from 'vue'
import { IdeaApi, NoteApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { renderMarkdown } from '@/utils/markdown'
import type { Note } from '@/types'

const emit = defineEmits<{
  close: []
  created: [id: string, slug: string]
}>()

const auth = useAuthStore()
const ui = useUiStore()

// ── 编辑模式 ──────────────────────────────────────────────────────────────────
type IntroMode = 'markdown' | 'latex'
const introMode = ref<IntroMode>('markdown')

// ── 表单字段 ──────────────────────────────────────────────────────────────────
const name = ref('')
const tagline = ref('')
const description = ref('')
const introContent = ref('')
const category = ref('')
const tagsRaw = ref('')
const sdk = ref('GRADIO')
const embedUrl = ref('')
const icon = ref('💡')
const iconUrl = ref('')            // 上传后的图标 URL
const hardware = ref('')
const license = ref('')

// ── App 运行模式配置 ──────────────────────────────────────────────────────────
type AppMode = 'EXTERNAL' | 'CONTAINER'
const appMode = ref<AppMode>('EXTERNAL')
const externalUrl = ref('')
const codeArchiveUrl = ref('')
const codeArchiveUploading = ref(false)
const entryFile = ref('app.py')
const runtimeVersion = ref('')
const containerPort = ref(7860)
const containerMemory = ref(512)
const containerCpu = ref(1)
const containerEnv = ref<Array<{ key: string; value: string }>>([])

function addEnvVar() {
  containerEnv.value.push({ key: '', value: '' })
}
function removeEnvVar(idx: number) {
  containerEnv.value.splice(idx, 1)
}

async function uploadCodeArchive(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  const validExts = ['.zip', '.tar', '.tar.gz', '.tgz']
  const ext = file.name.toLowerCase().match(/\.(zip|tar|tar\.gz|tgz)$/)
  if (!ext) {
    ui.toast('请上传 .zip / .tar / .tar.gz 格式的代码包', 'warning')
    return
  }
  if (file.size > 500 * 1024 * 1024) {
    ui.toast('代码包不能超过 500MB', 'warning')
    return
  }
  codeArchiveUploading.value = true
  try {
    const res = await NoteApi.uploadAttachmentFile(file)
    codeArchiveUrl.value = res.url
    ui.toast('代码包上传成功', 'success')
  } catch (err: any) {
    ui.toast(err?.message || '代码包上传失败', 'warning')
  } finally {
    codeArchiveUploading.value = false
  }
}

// ── 下载限制 ──────────────────────────────────────────────────────────────────
type FileAccessMode = 'free' | 'apply' | 'paid'
const fileAccessMode = ref<FileAccessMode>('free')
const filePrice = ref<number>(0)

// ── 步骤控制 ──────────────────────────────────────────────────────────────────
const step = ref<'basic' | 'intro' | 'advanced'>('basic')

// ── 预览 ──────────────────────────────────────────────────────────────────────
const showPreview = ref(false)

// ── 图标上传 ──────────────────────────────────────────────────────────────────
const iconInputRef = ref<HTMLInputElement>()
const iconUploading = ref(false)

async function pickIcon(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    ui.toast('请选择图片文件', 'warning')
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    ui.toast('图标文件不能超过 5MB', 'warning')
    return
  }
  iconUploading.value = true
  try {
    const res = await NoteApi.uploadAttachmentFile(file)
    iconUrl.value = res.url
    icon.value = ''  // 清空 emoji，使用上传的图标
    ui.toast('图标上传成功', 'success')
  } catch (err: any) {
    ui.toast(err?.message || '图标上传失败', 'warning')
  } finally {
    iconUploading.value = false
    if (iconInputRef.value) iconInputRef.value.value = ''
  }
}

function selectEmoji(emoji: string) {
  icon.value = emoji
  iconUrl.value = ''  // 清空上传图标，使用 emoji
  showIconPicker.value = false
}

function clearUploadedIcon() {
  iconUrl.value = ''
  icon.value = '💡'
}

const displayIcon = computed(() => {
  if (iconUrl.value) return ''
  return icon.value || '💡'
})

// ── 文件上传（类似 HuggingFace Space） ──────────────────────────────────────
interface UploadedFile {
  id: string
  name: string
  url: string
  size: number
}

const uploadedFiles = ref<UploadedFile[]>([])
const fileInputRef = ref<HTMLInputElement>()
const fileUploading = ref(false)
const dragOver = ref(false)

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function fileIcon(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || ''
  const map: Record<string, string> = {
    py: '🐍', js: '📜', ts: '📜', json: '📋', md: '📝', txt: '📄',
    csv: '📊', yaml: '⚙️', yml: '⚙️', toml: '⚙️', sh: '💻',
    png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', svg: '🖼', webp: '🖼',
    mp4: '🎬', mp3: '🎵', wav: '🎵', zip: '📦', tar: '📦', gz: '📦',
    pdf: '📕', html: '🌐', css: '🎨', ipynb: '📓',
    pt: '🧠', onnx: '🧠', safetensors: '🧠', bin: '🧠', h5: '🧠',
  }
  return map[ext] || '📄'
}

async function uploadFiles(fileList: FileList | File[]) {
  const files = Array.from(fileList)
  if (!files.length) return
  fileUploading.value = true
  let successCount = 0
  for (const file of files) {
    try {
      const res = await NoteApi.uploadAttachmentFile(file)
      uploadedFiles.value.push({
        id: res.id,
        name: file.name,
        url: res.url,
        size: res.size || file.size,
      })
      successCount++
    } catch (err: any) {
      ui.toast(`上传 ${file.name} 失败: ${err?.message || '未知错误'}`, 'warning')
    }
  }
  fileUploading.value = false
  if (successCount > 0) {
    ui.toast(`成功上传 ${successCount} 个文件`, 'success')
  }
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function onFileInputChange(evt: Event) {
  const files = (evt.target as HTMLInputElement).files
  if (files) uploadFiles(files)
}

function onDrop(evt: DragEvent) {
  dragOver.value = false
  const files = evt.dataTransfer?.files
  if (files) uploadFiles(files)
}

function removeFile(idx: number) {
  uploadedFiles.value.splice(idx, 1)
}

const totalUploadSize = computed(() => {
  return uploadedFiles.value.reduce((sum, f) => sum + f.size, 0)
})

// ── LaTeX 渲染 ──────────────────────────────────────────────────────────────
function renderLatexPreview(input: string): string {
  const raw = input || ''
  const preamble = raw.split(/\\begin\{document\}/)[0] || ''
  const bodyMatch = raw.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)
  let body = bodyMatch ? bodyMatch[1] : raw

  const titleFromPreamble = preamble.match(/\\title\*?\s*\{([^{}]+)\}/)?.[1] || ''
  const authorFromPreamble = preamble.match(/\\author\*?\s*\{([^{}]+)\}/)?.[1] || ''
  const dateFromPreamble = preamble.match(/\\date\*?\s*\{([^{}]+)\}/)?.[1] || ''

  interface Slot { kind: 'display' | 'inline' | 'verbatim'; content: string }
  const slots: Slot[] = []
  const slot = (kind: Slot['kind'], content: string) => {
    const idx = slots.length
    slots.push({ kind, content })
    return ` MATH${idx} `
  }

  body = body.replace(
    /\\begin\{(equation\*?|align\*?|aligned|gather\*?|multline\*?|displaymath|split|cases)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, env: string, inner: string) => {
      const normalized = env.replace(/\*$/, '')
      const b = inner.trim()
      let texSrc: string
      switch (normalized) {
        case 'align': case 'aligned': texSrc = `\\begin{aligned}${b}\\end{aligned}`; break
        case 'gather': texSrc = `\\begin{gathered}${b}\\end{gathered}`; break
        case 'multline': texSrc = `\\begin{aligned}${b}\\end{aligned}`; break
        case 'cases': texSrc = `\\begin{cases}${b}\\end{cases}`; break
        case 'split': texSrc = `\\begin{aligned}${b}\\end{aligned}`; break
        default: texSrc = b
      }
      return slot('display', texSrc)
    }
  )
  body = body.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => slot('display', inner.trim()))
  body = body.replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => slot('display', inner.trim()))
  body = body.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => slot('inline', inner.trim()))
  body = body.replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_m, pre: string, inner: string) => pre + slot('inline', inner.trim()))
  body = body.replace(
    /\\begin\{(verbatim|lstlisting)\}([\s\S]*?)\\end\{\1\}/g,
    (_m, _env: string, inner: string) => slot('verbatim', inner)
  )

  let md = body
    .replace(/\\maketitle/g, '').replace(/\\tableofcontents/g, '')
    .replace(/\\newpage|\\clearpage|\\pagebreak/g, '\n\n').replace(/\\noindent/g, '')
    .replace(/\\par\b/g, '\n\n').replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:part|chapter)\*?\s*\{([^{}]+)\}/g, '\n# $1\n')
    .replace(/\\section\*?\s*\{([^{}]+)\}/g, '\n# $1\n')
    .replace(/\\subsection\*?\s*\{([^{}]+)\}/g, '\n## $1\n')
    .replace(/\\subsubsection\*?\s*\{([^{}]+)\}/g, '\n### $1\n')
    .replace(/\\paragraph\*?\s*\{([^{}]+)\}/g, '\n**$1**\n')
    .replace(/\\textbf\s*\{([^{}]+)\}/g, '**$1**')
    .replace(/\\textit\s*\{([^{}]+)\}/g, '*$1*')
    .replace(/\\emph\s*\{([^{}]+)\}/g, '*$1*')
    .replace(/\\underline\s*\{([^{}]+)\}/g, '<u>$1</u>')
    .replace(/\\texttt\s*\{([^{}]+)\}/g, '`$1`')
    .replace(/\\textsc\s*\{([^{}]+)\}/g, '$1')
    .replace(/\\textsuperscript\s*\{([^{}]+)\}/g, '<sup>$1</sup>')
    .replace(/\\textsubscript\s*\{([^{}]+)\}/g, '<sub>$1</sub>')
    .replace(/\\href\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '[$2]($1)')
    .replace(/\\url\s*\{([^{}]+)\}/g, '<$1>')
    .replace(/\\(?:eqref|ref|pageref)\s*\{([^{}]+)\}/g, '[$1]')
    .replace(/\\cite(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g, '[$1]')
    .replace(/\\footnote\s*\{([^{}]+)\}/g, ' _($1)_ ')
    .replace(/\\begin\{itemize\}/g, '\n').replace(/\\end\{itemize\}/g, '\n')
    .replace(/\\begin\{enumerate\}/g, '\n').replace(/\\end\{enumerate\}/g, '\n')
    .replace(/\\begin\{description\}/g, '\n').replace(/\\end\{description\}/g, '\n')
    .replace(/\\item\s*\[([^\]]+)\]\s*/g, '\n- **$1** ').replace(/\\item\s+/g, '\n- ')
    .replace(/\\begin\{figure\}\[?[^\]]*\]?/g, '\n').replace(/\\end\{figure\}/g, '\n')
    .replace(/\\begin\{table\}\[?[^\]]*\]?/g, '\n').replace(/\\end\{table\}/g, '\n')
    .replace(/\\centering/g, '')
    .replace(/\\caption\s*\{([^{}]+)\}/g, '\n> **图表：** $1\n')
    .replace(/\\includegraphics(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g, '_（图片：$1）_')
    .replace(/\\begin\{(quote|quotation|abstract)\}/g, '\n> ')
    .replace(/\\end\{(quote|quotation|abstract)\}/g, '\n')
    .replace(/\\\\(?:\[[^\]]*\])?/g, '  \n')
    .replace(/\\vspace\s*\{[^{}]*\}/g, '').replace(/\\hspace\s*\{[^{}]*\}/g, ' ')
    .replace(/\\hfill/g, ' ').replace(/\\smallskip|\\medskip|\\bigskip/g, '\n\n')
    .replace(/\\(usepackage|documentclass|setlength|renewcommand|newcommand|providecommand|setcounter|pagestyle|thispagestyle|bibliographystyle|bibliography|input|include|AtBeginDocument|AtEndDocument|geometry)(\[[^\]]*\])?\s*\{[^{}]*\}/g, '')
    .replace(/\\&/g, '&').replace(/\\%/g, '%').replace(/\\_/g, '_')
    .replace(/\\#/g, '#').replace(/\\\$/g, '$').replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}').replace(/~/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

  const header: string[] = []
  if (titleFromPreamble) header.push(`# ${titleFromPreamble.trim()}`)
  if (authorFromPreamble) header.push(`*${authorFromPreamble.trim()}*`)
  if (dateFromPreamble) header.push(`${dateFromPreamble.trim()}`)
  if (header.length) md = `${header.join('\n\n')}\n\n${md}`

  md = md.replace(/ MATH(\d+)(?= |\n|$)/gm, (_m, idxStr: string) => {
    const s = slots[Number(idxStr)]
    if (!s) return ''
    if (s.kind === 'display') return `\n\n$$\n${s.content}\n$$\n\n`
    if (s.kind === 'inline') return `$${s.content}$`
    return `\n\n\`\`\`\n${s.content}\n\`\`\`\n\n`
  })

  if (!md) {
    const hint = bodyMatch
      ? '文档内容为空，请在 `\\begin{document}` 和 `\\end{document}` 之间添加内容'
      : '请添加 `\\begin{document}` ... `\\end{document}` 并在其中编写内容'
    return `<p style="color:var(--tx3);font-style:italic">${hint}</p>`
  }
  return renderMarkdown(md)
}

const previewHtml = computed(() => {
  if (!introContent.value.trim()) return ''
  return introMode.value === 'latex'
    ? renderLatexPreview(introContent.value)
    : renderMarkdown(introContent.value)
})

// LaTeX 默认模板
const LATEX_STARTER = `\\documentclass{article}
\\usepackage{amsmath}
\\usepackage[UTF8]{ctex}

\\title{项目标题}
\\author{作者}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{项目介绍}

在这里介绍你的项目...

\\section{功能特性}

\\begin{itemize}
  \\item 功能一
  \\item 功能二
  \\item 功能三
\\end{itemize}

\\section{使用方法}

\\begin{enumerate}
  \\item 步骤一
  \\item 步骤二
\\end{enumerate}

\\section{数学公式示例}

行内公式：$E = mc^2$

显示公式：
\\begin{equation}
  \\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}

\\end{document}`

function switchMode(mode: IntroMode) {
  if (mode === introMode.value) return
  if (!introContent.value.trim()) {
    introContent.value = mode === 'latex' ? LATEX_STARTER : ''
  }
  introMode.value = mode
  showPreview.value = false
}

// ── 工具栏快捷插入 ──────────────────────────────────────────────────────────
const latexSnippets = [
  { label: '§', title: '章节', text: '\\section{标题}\n' },
  { label: '§§', title: '小节', text: '\\subsection{小节}\n' },
  { label: 'B', title: '粗体', text: '\\textbf{文字}' },
  { label: 'I', title: '斜体', text: '\\textit{文字}' },
  { label: '$', title: '行内公式', text: '$公式$' },
  { label: '$$', title: '显示公式', text: '\n\\begin{equation}\n  \n\\end{equation}\n' },
  { label: '≡', title: '无序列表', text: '\n\\begin{itemize}\n  \\item 项目\n\\end{itemize}\n' },
  { label: '①', title: '有序列表', text: '\n\\begin{enumerate}\n  \\item 项目\n\\end{enumerate}\n' },
  { label: '`', title: '代码', text: '\n\\begin{verbatim}\n代码\n\\end{verbatim}\n' },
]

const mdSnippets = [
  { label: 'H', title: '标题', text: '\n## 标题\n' },
  { label: 'B', title: '粗体', text: '**粗体**' },
  { label: 'I', title: '斜体', text: '*斜体*' },
  { label: '$', title: '行内公式', text: '$公式$' },
  { label: '$$', title: '显示公式', text: '\n$$\n公式\n$$\n' },
  { label: '{ }', title: '代码块', text: '\n```\n代码\n```\n' },
  { label: '≡', title: '列表', text: '\n- 列表项\n' },
  { label: '🔗', title: '链接', text: '[链接文字](https://)' },
]

function insertSnippet(text: string) {
  introContent.value += text
}

// ── 笔记选择 ──────────────────────────────────────────────────────────────────
const showNotePicker = ref(false)
const notes = ref<Note[]>([])
const notesLoading = ref(false)
const noteSearch = ref('')
const noteFilterMode = ref<'all' | 'markdown' | 'latex'>('all')

function getNoteType(note: Note): 'markdown' | 'latex' {
  return (note.tags || []).includes('__type:latex') ? 'latex' : 'markdown'
}

const filteredNotes = computed(() => {
  let list = notes.value
  if (noteFilterMode.value !== 'all') {
    list = list.filter(n => getNoteType(n) === noteFilterMode.value)
  }
  if (noteSearch.value.trim()) {
    const q = noteSearch.value.toLowerCase()
    list = list.filter(n =>
      n.title.toLowerCase().includes(q) ||
      (n.contentMarkdown || '').toLowerCase().includes(q)
    )
  }
  return list
})

async function openNotePicker() {
  showNotePicker.value = true
  if (notes.value.length) return
  notesLoading.value = true
  try {
    const list = await NoteApi.list()
    notes.value = Array.isArray(list) ? list : []
  } catch {
    ui.toast('笔记加载失败', 'warning')
  } finally {
    notesLoading.value = false
  }
}

function pickNote(note: Note) {
  const type = getNoteType(note)
  introMode.value = type
  introContent.value = note.contentMarkdown || ''
  if (!name.value && note.title) name.value = note.title
  showNotePicker.value = false
  showPreview.value = false
  ui.toast(`已从${type === 'latex' ? ' LaTeX ' : ' Markdown '}笔记「${note.title}」导入内容`, 'success')
}

// ── 图标 emoji 选择 ──────────────────────────────────────────────────────────
const iconOptions = ['💡', '🤖', '🎨', '🎵', '🎬', '📊', '🛠', '📚', '🎮', '💻', '🧠', '🌐', '🧊', '🔬', '🚀', '⚡', '🎯', '🔮', '🌟', '🦾']
const showIconPicker = ref(false)

// ── SDK / 分类选项 ────────────────────────────────────────────────────────────
const sdkOptions = ['GRADIO', 'STREAMLIT', 'DOCKER', 'STATIC', 'CUSTOM']
const categoryOptions = ['AI 应用', '图像生成', '自然语言处理', '音频处理', '视频处理', '数据分析', '开发工具', '教育', '游戏', '其他']

// ── 提交 ──────────────────────────────────────────────────────────────────────
const submitting = ref(false)

function normalizeTags(raw: string): string[] {
  return raw.split(/[,，\s]+/).map(t => t.trim()).filter(Boolean)
}

function slugify(s: string): string {
  return s.toLowerCase().trim()
    .replace(/[\u4e00-\u9fa5]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `idea-${Date.now()}`
}

const canSubmit = computed(() => name.value.trim().length >= 2 && description.value.trim().length >= 10)

async function submit() {
  if (!canSubmit.value || submitting.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  submitting.value = true
  try {
    const tags = normalizeTags(tagsRaw.value)
    const introParagraphs = introContent.value.trim()
      ? introContent.value.split('\n\n').map(p => p.trim()).filter(Boolean)
      : []
    const extraTags = introMode.value === 'latex' ? ['__intro:latex'] : []
    // 构建文件元数据
    const filesMeta = uploadedFiles.value.map(f => ({
      id: f.id, name: f.name, url: f.url, size: String(f.size)
    }))
    // 确定 embedUrl：外部链接模式使用 externalUrl，容器模式后端自动分配
    const finalEmbedUrl = appMode.value === 'EXTERNAL'
      ? (externalUrl.value.trim() || embedUrl.value.trim() || undefined)
      : undefined
    const envVars = containerEnv.value.filter(e => e.key.trim())
    const result = await IdeaApi.create({
      name: name.value.trim(),
      slug: slugify(name.value.trim()),
      tagline: tagline.value.trim() || undefined,
      description: description.value.trim(),
      category: category.value || undefined,
      tags: [...tags, ...extraTags],
      sdk: sdk.value,
      embedUrl: finalEmbedUrl,
      cover: iconUrl.value || undefined,
      icon: iconUrl.value || icon.value || undefined,
      hardware: hardware.value.trim() || undefined,
      license: license.value.trim() || undefined,
      introHeading: introContent.value.trim() ? `关于 ${name.value.trim()}` : undefined,
      introParagraphs: introParagraphs.length ? introParagraphs : undefined,
      features: filesMeta.length ? filesMeta : undefined,
      // App 运行配置
      appMode: appMode.value,
      externalUrl: appMode.value === 'EXTERNAL' ? (externalUrl.value.trim() || undefined) : undefined,
      codeArchiveUrl: codeArchiveUrl.value || undefined,
      codeSize: totalUploadSize.value || undefined,
      entryFile: entryFile.value.trim() || undefined,
      runtimeVersion: runtimeVersion.value.trim() || undefined,
      containerPort: appMode.value === 'CONTAINER' ? containerPort.value : undefined,
      containerMemory: appMode.value === 'CONTAINER' ? containerMemory.value : undefined,
      containerCpu: appMode.value === 'CONTAINER' ? containerCpu.value : undefined,
      containerEnv: envVars.length ? envVars : undefined,
    } as any)
    ui.toast('Idea 已提交，等待审核后将在社区展示', 'success')
    emit('created', result.id, result.slug)
    emit('close')
  } catch (error: any) {
    ui.toast(error?.message || '提交失败，请稍后重试', 'warning')
  } finally {
    submitting.value = false
  }
}

function close() { emit('close') }

function goStep(s: 'basic' | 'intro' | 'advanced') {
  if (s !== 'basic' && !name.value.trim()) {
    ui.toast('请先填写 Idea 名称', 'warning')
    return
  }
  step.value = s
}
</script>

<template>
  <teleport to="body">
    <div class="uim-overlay" @click.self="close">
      <div class="uim-modal">
        <!-- 头部 -->
        <div class="uim-header">
          <div class="uim-header-left">
            <span v-if="iconUrl" class="uim-icon-img-wrap">
              <img :src="iconUrl" class="uim-icon-img" alt="icon" />
            </span>
            <span v-else class="uim-icon">{{ icon }}</span>
            <div>
              <div class="uim-title">发布 Idea</div>
              <div class="uim-sub">分享你的 AI 项目与创意</div>
            </div>
          </div>
          <button class="uim-close" @click="close">✕</button>
        </div>

        <!-- 步骤导航 -->
        <div class="uim-steps">
          <button class="uim-step" :class="{ on: step === 'basic' }" @click="goStep('basic')">
            <span class="uim-step-num">1</span> 基本信息
          </button>
          <span class="uim-step-arrow">›</span>
          <button class="uim-step" :class="{ on: step === 'intro' }" @click="goStep('intro')">
            <span class="uim-step-num">2</span> 介绍内容
          </button>
          <span class="uim-step-arrow">›</span>
          <button class="uim-step" :class="{ on: step === 'advanced' }" @click="goStep('advanced')">
            <span class="uim-step-num">3</span> 文件与配置
          </button>
        </div>

        <!-- 内容区 -->
        <div class="uim-body">

          <!-- ── 步骤 1：基本信息 ── -->
          <div v-show="step === 'basic'" class="uim-section">

            <!-- 图标：emoji 选择 + 本地上传 -->
            <div class="uim-field">
              <label class="uim-label">图标</label>
              <div class="uim-icon-area">
                <div class="uim-icon-preview" @click="showIconPicker = !showIconPicker">
                  <img v-if="iconUrl" :src="iconUrl" class="uim-icon-preview-img" alt="icon" />
                  <span v-else class="uim-icon-preview-emoji">{{ icon }}</span>
                </div>
                <div class="uim-icon-actions">
                  <button class="uim-icon-action-btn" @click="showIconPicker = !showIconPicker">
                    😀 选择 Emoji
                  </button>
                  <button class="uim-icon-action-btn" :disabled="iconUploading" @click="iconInputRef?.click()">
                    {{ iconUploading ? '上传中...' : '📤 上传图标' }}
                  </button>
                  <button v-if="iconUrl" class="uim-icon-action-btn uim-icon-action-clear" @click="clearUploadedIcon">
                    ✕ 清除
                  </button>
                  <input ref="iconInputRef" type="file" accept="image/*" hidden @change="pickIcon" />
                </div>
                <div class="uim-hint">支持 PNG/JPG/SVG/WebP，最大 5MB</div>

                <!-- emoji 选择面板 -->
                <div v-if="showIconPicker" class="uim-icon-picker">
                  <span v-for="ic in iconOptions" :key="ic" class="uim-icon-opt" :class="{ on: icon === ic && !iconUrl }" @click="selectEmoji(ic)">{{ ic }}</span>
                </div>
              </div>
            </div>

            <div class="uim-field">
              <label class="uim-label">名称 <span class="uim-required">*</span></label>
              <input class="uim-input" v-model="name" placeholder="例如：AI 图像生成器" maxlength="60" />
              <div class="uim-hint">{{ name.length }}/60</div>
            </div>

            <div class="uim-field">
              <label class="uim-label">一句话介绍</label>
              <input class="uim-input" v-model="tagline" placeholder="用一句话描述你的 Idea..." maxlength="120" />
            </div>

            <div class="uim-field">
              <label class="uim-label">详细描述 <span class="uim-required">*</span></label>
              <textarea class="uim-textarea" v-model="description" placeholder="详细描述你的 Idea 是什么、能做什么..." rows="4" maxlength="2000"></textarea>
              <div class="uim-hint">{{ description.length }}/2000</div>
            </div>

            <div class="uim-field-row">
              <div class="uim-field">
                <label class="uim-label">分类</label>
                <select class="uim-select" v-model="category">
                  <option value="">请选择分类</option>
                  <option v-for="cat in categoryOptions" :key="cat" :value="cat">{{ cat }}</option>
                </select>
              </div>
              <div class="uim-field">
                <label class="uim-label">SDK / 框架</label>
                <select class="uim-select" v-model="sdk">
                  <option v-for="s in sdkOptions" :key="s" :value="s">{{ s }}</option>
                </select>
              </div>
            </div>

            <div class="uim-field">
              <label class="uim-label">标签</label>
              <input class="uim-input" v-model="tagsRaw" placeholder="用逗号或空格分隔，例如：stable-diffusion, text-to-image" />
              <div class="uim-hint">多个标签用逗号或空格分隔</div>
            </div>
          </div>

          <!-- ── 步骤 2：介绍内容 ── -->
          <div v-show="step === 'intro'" class="uim-section">
            <!-- 工具栏 -->
            <div class="uim-intro-toolbar">
              <div class="uim-mode-switch">
                <button class="uim-mode-btn" :class="{ on: introMode === 'markdown' }" @click="switchMode('markdown')" title="Markdown 模式">
                  <span class="uim-mode-icon">MD</span> Markdown
                </button>
                <button class="uim-mode-btn" :class="{ on: introMode === 'latex' }" @click="switchMode('latex')" title="LaTeX 模式">
                  <span class="uim-mode-icon">∑</span> LaTeX
                </button>
              </div>
              <div class="uim-intro-toolbar-right">
                <button class="uim-note-btn" @click="openNotePicker">📒 从笔记导入</button>
                <div class="uim-preview-toggle">
                  <button :class="{ on: !showPreview }" @click="showPreview = false">编辑</button>
                  <button :class="{ on: showPreview }" @click="showPreview = true">预览</button>
                </div>
              </div>
            </div>

            <div class="uim-mode-hint" :class="introMode">
              <span v-if="introMode === 'markdown'">
                📝 Markdown 模式 — 支持标题、列表、代码块、行内公式 <code>$...$</code>、显示公式 <code>$$...$$</code>
              </span>
              <span v-else>
                📐 LaTeX 模式 — 支持完整 LaTeX 语法，数学公式使用 KaTeX 渲染
              </span>
            </div>

            <!-- 编辑器 -->
            <div v-if="!showPreview" class="uim-md-editor-wrap">
              <div class="uim-md-toolbar">
                <template v-if="introMode === 'markdown'">
                  <button v-for="s in mdSnippets" :key="s.label" class="uim-md-tool" :title="s.title" @click="insertSnippet(s.text)">{{ s.label }}</button>
                </template>
                <template v-else>
                  <button v-for="s in latexSnippets" :key="s.label" class="uim-md-tool" :title="s.title" @click="insertSnippet(s.text)">{{ s.label }}</button>
                </template>
                <span class="uim-md-tool-sep"></span>
                <span class="uim-md-chars">{{ introContent.length }} 字符</span>
              </div>
              <textarea
                class="uim-md-textarea"
                v-model="introContent"
                :placeholder="introMode === 'latex'
                  ? '在此输入 LaTeX 文档...\n\n\\documentclass{article}\n\\begin{document}\n\n内容\n\n\\end{document}'
                  : '# 项目介绍\n\n在这里用 Markdown 详细介绍你的 Idea...\n\n## 功能特性\n\n- 功能一\n- 功能二'"
                rows="16"
                spellcheck="false"
              ></textarea>
            </div>

            <!-- 预览 -->
            <div v-else class="uim-md-preview">
              <div v-if="previewHtml" class="idea-markdown rendered-intro" v-html="previewHtml"></div>
              <div v-else class="uim-md-empty">暂无内容，请切换到编辑模式输入内容</div>
            </div>

            <!-- 笔记选择器 -->
            <div v-if="showNotePicker" class="uim-note-picker">
              <div class="uim-note-picker-header">
                <span>从笔记导入介绍内容</span>
                <button class="uim-close-sm" @click="showNotePicker = false">✕</button>
              </div>
              <div class="uim-note-filter">
                <button class="uim-note-filter-btn" :class="{ on: noteFilterMode === 'all' }" @click="noteFilterMode = 'all'">全部</button>
                <button class="uim-note-filter-btn" :class="{ on: noteFilterMode === 'markdown' }" @click="noteFilterMode = 'markdown'">📄 Markdown</button>
                <button class="uim-note-filter-btn" :class="{ on: noteFilterMode === 'latex' }" @click="noteFilterMode = 'latex'">📐 LaTeX</button>
                <div class="uim-note-search-wrap">
                  <input v-model="noteSearch" placeholder="搜索笔记..." class="uim-input uim-note-search-input" />
                </div>
              </div>
              <div class="uim-note-list">
                <div v-if="notesLoading" class="uim-note-loading">加载笔记中...</div>
                <div v-else-if="!filteredNotes.length" class="uim-note-empty">
                  {{ notes.length ? '没有匹配的笔记' : '暂无笔记，请先在笔记页面创建' }}
                </div>
                <div v-for="note in filteredNotes" :key="note.id" class="uim-note-item" @click="pickNote(note)">
                  <div class="uim-note-item-left">
                    <span class="uim-note-type-badge" :class="getNoteType(note)">
                      {{ getNoteType(note) === 'latex' ? '📐 LaTeX' : '📄 MD' }}
                    </span>
                    <div class="uim-note-item-title">{{ note.title || '无标题' }}</div>
                  </div>
                  <div class="uim-note-item-meta">
                    <span>{{ note.contentMarkdown?.length || 0 }} 字符</span>
                    <span>{{ new Date(note.updatedAt).toLocaleDateString('zh-CN') }}</span>
                  </div>
                  <div class="uim-note-item-preview">{{ (note.contentMarkdown || '').slice(0, 80) }}...</div>
                </div>
              </div>
            </div>
          </div>

          <!-- ── 步骤 3：文件上传与高级配置 ── -->
          <div v-show="step === 'advanced'" class="uim-section">

            <!-- 文件上传区域 -->
            <div class="uim-field">
              <label class="uim-label">项目文件</label>
              <div class="uim-hint" style="margin-bottom:6px">上传项目相关文件，如代码、模型权重、数据集、文档等（类似 HuggingFace Space 文件仓库）</div>

              <!-- 拖拽上传区 -->
              <div
                class="uim-dropzone"
                :class="{ dragging: dragOver, uploading: fileUploading }"
                @dragover.prevent="dragOver = true"
                @dragleave="dragOver = false"
                @drop.prevent="onDrop"
                @click="fileInputRef?.click()"
              >
                <div v-if="fileUploading" class="uim-dropzone-inner">
                  <div class="uim-dropzone-spinner"></div>
                  <div class="uim-dropzone-text">正在上传文件...</div>
                </div>
                <div v-else class="uim-dropzone-inner">
                  <div class="uim-dropzone-icon">📁</div>
                  <div class="uim-dropzone-text">
                    拖拽文件到此处，或 <span class="uim-dropzone-link">点击选择文件</span>
                  </div>
                  <div class="uim-dropzone-hint">支持任意文件类型，可多选</div>
                </div>
                <input ref="fileInputRef" type="file" multiple hidden @change="onFileInputChange" />
              </div>

              <!-- 已上传文件列表 -->
              <div v-if="uploadedFiles.length" class="uim-file-list">
                <div class="uim-file-list-header">
                  <span>已上传 {{ uploadedFiles.length }} 个文件</span>
                  <span class="uim-file-total-size">总计 {{ humanSize(totalUploadSize) }}</span>
                </div>
                <div v-for="(file, idx) in uploadedFiles" :key="file.id" class="uim-file-item">
                  <span class="uim-file-icon">{{ fileIcon(file.name) }}</span>
                  <span class="uim-file-name">{{ file.name }}</span>
                  <span class="uim-file-size">{{ humanSize(file.size) }}</span>
                  <button class="uim-file-remove" @click.stop="removeFile(idx)" title="移除">✕</button>
                </div>
              </div>
            </div>

            <!-- 下载限制设置 -->
            <div class="uim-field">
              <label class="uim-label">下载设置</label>
              <div class="uim-hint" style="margin-bottom:8px">设置其他用户下载你的项目文件的方式</div>
              <div class="uim-access-modes">
                <div
                  class="uim-access-card"
                  :class="{ on: fileAccessMode === 'free' }"
                  @click="fileAccessMode = 'free'"
                >
                  <div class="uim-access-card-icon">🌐</div>
                  <div class="uim-access-card-body">
                    <div class="uim-access-card-title">免费下载</div>
                    <div class="uim-access-card-desc">所有用户均可直接下载文件</div>
                  </div>
                  <div class="uim-access-radio" :class="{ checked: fileAccessMode === 'free' }"></div>
                </div>
                <div
                  class="uim-access-card"
                  :class="{ on: fileAccessMode === 'apply' }"
                  @click="fileAccessMode = 'apply'"
                >
                  <div class="uim-access-card-icon">📋</div>
                  <div class="uim-access-card-body">
                    <div class="uim-access-card-title">申请下载</div>
                    <div class="uim-access-card-desc">用户需提交申请，你审核通过后才可下载</div>
                  </div>
                  <div class="uim-access-radio" :class="{ checked: fileAccessMode === 'apply' }"></div>
                </div>
                <div
                  class="uim-access-card"
                  :class="{ on: fileAccessMode === 'paid' }"
                  @click="fileAccessMode = 'paid'"
                >
                  <div class="uim-access-card-icon">💰</div>
                  <div class="uim-access-card-body">
                    <div class="uim-access-card-title">付费下载</div>
                    <div class="uim-access-card-desc">用户需支付费用后才可下载全部文件</div>
                  </div>
                  <div class="uim-access-radio" :class="{ checked: fileAccessMode === 'paid' }"></div>
                </div>
              </div>

              <!-- 付费价格输入 -->
              <div v-if="fileAccessMode === 'paid'" class="uim-price-row">
                <label class="uim-label">下载价格 (¥)</label>
                <div class="uim-price-input-wrap">
                  <span class="uim-price-prefix">¥</span>
                  <input class="uim-input uim-price-input" type="number" v-model.number="filePrice" min="0" step="0.01" placeholder="0.00" />
                </div>
                <div class="uim-hint">设置为 0 则等同于免费下载</div>
              </div>
            </div>

            <!-- App 运行模式选择 -->
            <div class="uim-field">
              <label class="uim-label">App 运行模式</label>
              <div class="uim-hint" style="margin-bottom:8px">选择应用的加载方式，两种模式都需要上传代码</div>
              <div class="uim-access-modes">
                <div class="uim-access-card" :class="{ on: appMode === 'EXTERNAL' }" @click="appMode = 'EXTERNAL'">
                  <div class="uim-access-card-icon">🌐</div>
                  <div class="uim-access-card-body">
                    <div class="uim-access-card-title">外部链接</div>
                    <div class="uim-access-card-desc">通过 iframe 加载已部署的外部应用（Gradio / Streamlit / Vercel 等）</div>
                  </div>
                  <div class="uim-access-radio" :class="{ checked: appMode === 'EXTERNAL' }"></div>
                </div>
                <div class="uim-access-card" :class="{ on: appMode === 'CONTAINER' }" @click="appMode = 'CONTAINER'">
                  <div class="uim-access-card-icon">🐳</div>
                  <div class="uim-access-card-body">
                    <div class="uim-access-card-title">容器化运行</div>
                    <div class="uim-access-card-desc">平台自动构建并运行你的代码，分配独立运行环境</div>
                  </div>
                  <div class="uim-access-radio" :class="{ checked: appMode === 'CONTAINER' }"></div>
                </div>
              </div>
            </div>

            <!-- 外部链接模式配置 -->
            <div v-if="appMode === 'EXTERNAL'" class="uim-field">
              <label class="uim-label">应用体验地址 <span class="uim-required">*</span></label>
              <input class="uim-input" v-model="externalUrl" placeholder="https://your-app.hf.space 或 https://your-app.vercel.app" />
              <div class="uim-hint">填写已部署的应用 URL，用户可在 App 标签页直接体验</div>
            </div>

            <!-- 容器化模式配置 -->
            <div v-if="appMode === 'CONTAINER'" class="uim-container-config">
              <div class="uim-field">
                <label class="uim-label">代码包 <span class="uim-required">*</span></label>
                <div class="uim-hint" style="margin-bottom:6px">上传项目代码压缩包（.zip / .tar.gz），平台将自动构建并运行</div>
                <div class="uim-code-upload-area">
                  <div v-if="codeArchiveUrl" class="uim-code-uploaded">
                    <span class="uim-code-uploaded-icon">📦</span>
                    <span class="uim-code-uploaded-text">代码包已上传</span>
                    <button class="uim-code-uploaded-clear" @click="codeArchiveUrl = ''">重新上传</button>
                  </div>
                  <label v-else class="uim-code-upload-btn" :class="{ uploading: codeArchiveUploading }">
                    <span v-if="codeArchiveUploading">上传中...</span>
                    <span v-else>📤 选择代码包</span>
                    <input type="file" accept=".zip,.tar,.tar.gz,.tgz" hidden @change="uploadCodeArchive" />
                  </label>
                </div>
              </div>

              <div class="uim-field-row">
                <div class="uim-field">
                  <label class="uim-label">入口文件</label>
                  <input class="uim-input" v-model="entryFile" placeholder="app.py" />
                  <div class="uim-hint">应用启动入口，默认 app.py</div>
                </div>
                <div class="uim-field">
                  <label class="uim-label">运行时版本</label>
                  <input class="uim-input" v-model="runtimeVersion" placeholder="python3.11" />
                  <div class="uim-hint">如 python3.11、node18</div>
                </div>
              </div>

              <div class="uim-field-row">
                <div class="uim-field">
                  <label class="uim-label">端口</label>
                  <input class="uim-input" type="number" v-model.number="containerPort" placeholder="7860" />
                  <div class="uim-hint">应用监听端口，默认 7860</div>
                </div>
                <div class="uim-field">
                  <label class="uim-label">内存 (MB)</label>
                  <input class="uim-input" type="number" v-model.number="containerMemory" placeholder="512" />
                  <div class="uim-hint">分配内存，默认 512MB</div>
                </div>
                <div class="uim-field">
                  <label class="uim-label">CPU (核)</label>
                  <input class="uim-input" type="number" v-model.number="containerCpu" placeholder="1" />
                  <div class="uim-hint">分配 CPU，默认 1 核</div>
                </div>
              </div>

              <!-- 环境变量 -->
              <div class="uim-field">
                <label class="uim-label">环境变量</label>
                <div class="uim-hint" style="margin-bottom:6px">配置应用运行时的环境变量（如 API Key 等）</div>
                <div class="uim-env-list">
                  <div v-for="(env, idx) in containerEnv" :key="idx" class="uim-env-row">
                    <input class="uim-input uim-env-key" v-model="env.key" placeholder="KEY" />
                    <span class="uim-env-eq">=</span>
                    <input class="uim-input uim-env-val" v-model="env.value" placeholder="value" />
                    <button class="uim-file-remove" @click="removeEnvVar(idx)">✕</button>
                  </div>
                </div>
                <button class="uim-add-env-btn" @click="addEnvVar">+ 添加环境变量</button>
              </div>
            </div>

            <!-- 其他配置 -->
            <div class="uim-field-row">
              <div class="uim-field">
                <label class="uim-label">硬件需求</label>
                <input class="uim-input" v-model="hardware" placeholder="例如：T4 GPU, A10G, CPU Basic" />
              </div>
              <div class="uim-field">
                <label class="uim-label">许可证</label>
                <input class="uim-input" v-model="license" placeholder="例如：MIT, Apache-2.0" />
              </div>
            </div>

            <div class="uim-info-box">
              <div class="uim-info-icon">ℹ️</div>
              <div class="uim-info-text">
                提交后 Idea 将进入审核队列，审核通过后将在社区公开展示。审核通常在 24 小时内完成。
              </div>
            </div>
          </div>
        </div>

        <!-- 底部操作 -->
        <div class="uim-footer">
          <div class="uim-footer-left">
            <button v-if="step !== 'basic'" class="btn btn-g btn-sm" @click="goStep(step === 'advanced' ? 'intro' : 'basic')">← 上一步</button>
          </div>
          <div class="uim-footer-right">
            <button class="btn btn-g btn-sm" @click="close">取消</button>
            <button
              v-if="step !== 'advanced'"
              class="btn btn-p btn-sm"
              @click="goStep(step === 'basic' ? 'intro' : 'advanced')"
              :disabled="!name.trim()"
            >
              下一步 →
            </button>
            <button
              v-else
              class="btn btn-p btn-sm"
              :disabled="!canSubmit || submitting"
              @click="submit"
            >
              {{ submitting ? '提交中...' : '🚀 发布 Idea' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
/* ── 遮罩 & 弹窗容器 ── */
.uim-overlay {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(4px); z-index: 9000;
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.uim-modal {
  background: var(--nav-bg, #1a1a2e); border: 0.5px solid var(--bd, rgba(255,255,255,.1));
  border-radius: 16px; width: 100%; max-width: 720px; max-height: 90vh;
  display: flex; flex-direction: column; overflow: hidden;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
}

/* ── 头部 ── */
.uim-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 18px 20px 14px; border-bottom: 0.5px solid var(--bd); flex-shrink: 0;
}
.uim-header-left { display: flex; align-items: center; gap: 12px; }
.uim-icon { font-size: 32px; line-height: 1; }
.uim-icon-img-wrap { width: 36px; height: 36px; border-radius: 10px; overflow: hidden; flex-shrink: 0; }
.uim-icon-img { width: 100%; height: 100%; object-fit: cover; }
.uim-title { font-size: 16px; font-weight: 700; color: var(--tx); }
.uim-sub { font-size: 11px; color: var(--tx3); margin-top: 2px; }
.uim-close {
  width: 28px; height: 28px; border-radius: 8px; border: none;
  background: var(--s2); color: var(--tx3); cursor: pointer; font-size: 12px;
  display: flex; align-items: center; justify-content: center; transition: all 0.15s;
}
.uim-close:hover { background: var(--s3); color: var(--tx); }

/* ── 步骤导航 ── */
.uim-steps {
  display: flex; align-items: center; gap: 4px;
  padding: 10px 20px; border-bottom: 0.5px solid var(--bd); flex-shrink: 0; background: var(--s1);
}
.uim-step {
  display: flex; align-items: center; gap: 6px; padding: 5px 10px;
  border-radius: 7px; border: none; background: none; color: var(--tx3);
  font-size: 12px; font-family: var(--fn); cursor: pointer; transition: all 0.15s;
}
.uim-step.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }
.uim-step:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.uim-step-num {
  width: 18px; height: 18px; border-radius: 50%; background: var(--s3);
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 700; flex-shrink: 0;
}
.uim-step.on .uim-step-num { background: var(--amber, #f59e0b); color: #000; }
.uim-step-arrow { color: var(--tx3); font-size: 14px; opacity: 0.4; }

/* ── 内容区 ── */
.uim-body { flex: 1; overflow-y: auto; padding: 18px 20px; }
.uim-section { display: flex; flex-direction: column; gap: 14px; }

/* ── 字段 ── */
.uim-field { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.uim-field-row { display: flex; gap: 12px; }
.uim-label { font-size: 12px; font-weight: 600; color: var(--tx2); }
.uim-required { color: #ef4444; }
.uim-input {
  background: var(--s2); border: 0.5px solid var(--bd2); border-radius: 8px;
  padding: 8px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn);
  outline: none; transition: border-color 0.15s; width: 100%; box-sizing: border-box;
}
.uim-input:focus { border-color: var(--amber, #f59e0b); }
.uim-textarea {
  background: var(--s2); border: 0.5px solid var(--bd2); border-radius: 8px;
  padding: 10px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn);
  outline: none; resize: vertical; min-height: 90px; transition: border-color 0.15s;
  width: 100%; box-sizing: border-box; line-height: 1.6;
}
.uim-textarea:focus { border-color: var(--amber, #f59e0b); }
.uim-select {
  background: var(--s2); border: 0.5px solid var(--bd2); border-radius: 8px;
  padding: 8px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn);
  outline: none; width: 100%; cursor: pointer; transition: border-color 0.15s;
}
.uim-select:focus { border-color: var(--amber, #f59e0b); }
.uim-hint { font-size: 10.5px; color: var(--tx3); }

/* ── 图标区域 ── */
.uim-icon-area { position: relative; display: flex; flex-direction: column; gap: 8px; }
.uim-icon-preview {
  width: 64px; height: 64px; border-radius: 14px; background: var(--s2);
  border: 1.5px dashed var(--bd2); display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: all 0.15s; overflow: hidden;
}
.uim-icon-preview:hover { border-color: var(--amber, #f59e0b); background: var(--s3); }
.uim-icon-preview-img { width: 100%; height: 100%; object-fit: cover; }
.uim-icon-preview-emoji { font-size: 32px; }
.uim-icon-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.uim-icon-action-btn {
  padding: 4px 10px; border-radius: 6px; border: 0.5px solid var(--bd2);
  background: var(--s2); font-size: 11.5px; color: var(--tx2); cursor: pointer;
  font-family: var(--fn); transition: all 0.12s; white-space: nowrap;
}
.uim-icon-action-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }
.uim-icon-action-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.uim-icon-action-clear { color: #ef4444; border-color: rgba(239,68,68,.3); }
.uim-icon-action-clear:hover { color: #ef4444; border-color: #ef4444; }
.uim-icon-picker {
  position: absolute; top: 80px; left: 0;
  background: var(--nav-bg); border: 0.5px solid var(--bd); border-radius: 10px;
  padding: 10px; display: flex; flex-wrap: wrap; gap: 4px; width: 260px;
  z-index: 100; box-shadow: 0 8px 24px rgba(0,0,0,.3);
}
.uim-icon-opt {
  width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
  font-size: 20px; border-radius: 7px; cursor: pointer; transition: background 0.12s;
}
.uim-icon-opt:hover, .uim-icon-opt.on { background: var(--ad, rgba(245,158,11,.15)); }

/* ── 介绍工具栏 ── */
.uim-intro-toolbar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
}
.uim-intro-toolbar-right { display: flex; align-items: center; gap: 8px; }

/* ── 模式切换 ── */
.uim-mode-switch { display: flex; border: 0.5px solid var(--bd2); border-radius: 9px; overflow: hidden; }
.uim-mode-btn {
  display: flex; align-items: center; gap: 6px; padding: 6px 14px;
  border: none; background: none; font-size: 12px; color: var(--tx3);
  cursor: pointer; font-family: var(--fn); transition: all 0.15s; font-weight: 500;
}
.uim-mode-btn.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }
.uim-mode-btn:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.uim-mode-icon {
  font-size: 10px; font-weight: 700; background: var(--s3);
  padding: 1px 4px; border-radius: 3px; font-family: monospace;
}
.uim-mode-btn.on .uim-mode-icon { background: rgba(245,158,11,.25); color: var(--amber, #f59e0b); }

/* ── 模式说明 ── */
.uim-mode-hint { padding: 7px 12px; border-radius: 7px; font-size: 11.5px; line-height: 1.5; }
.uim-mode-hint.markdown {
  background: rgba(99, 179, 237, 0.08); color: var(--tx3); border: 0.5px solid rgba(99, 179, 237, 0.15);
}
.uim-mode-hint.latex {
  background: rgba(154, 117, 230, 0.08); color: var(--tx3); border: 0.5px solid rgba(154, 117, 230, 0.2);
}
.uim-mode-hint code { background: var(--s3); padding: 1px 4px; border-radius: 3px; font-size: 11px; font-family: monospace; }

/* ── 笔记按钮 ── */
.uim-note-btn {
  display: flex; align-items: center; gap: 5px; padding: 5px 10px;
  background: var(--s2); border: 0.5px solid var(--bd2); border-radius: 7px;
  font-size: 11.5px; color: var(--tx2); cursor: pointer; font-family: var(--fn);
  transition: all 0.15s; white-space: nowrap;
}
.uim-note-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }

/* ── 预览切换 ── */
.uim-preview-toggle { display: flex; border: 0.5px solid var(--bd2); border-radius: 7px; overflow: hidden; }
.uim-preview-toggle button {
  padding: 5px 12px; border: none; background: none; font-size: 11.5px;
  color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all 0.15s;
}
.uim-preview-toggle button.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }

/* ── 编辑器 ── */
.uim-md-editor-wrap { border: 0.5px solid var(--bd2); border-radius: 10px; overflow: hidden; }
.uim-md-toolbar {
  display: flex; align-items: center; gap: 2px; padding: 6px 10px;
  background: var(--s2); border-bottom: 0.5px solid var(--bd);
}
.uim-md-tool {
  min-width: 28px; height: 26px; display: flex; align-items: center; justify-content: center;
  border: none; background: none; border-radius: 5px; font-size: 12px; color: var(--tx2);
  cursor: pointer; font-family: var(--fn); transition: all 0.12s; padding: 0 4px;
}
.uim-md-tool:hover { background: var(--s3); color: var(--tx); }
.uim-md-tool-sep { flex: 1; }
.uim-md-chars { font-size: 10px; color: var(--tx3); }
.uim-md-textarea {
  width: 100%; min-height: 280px; background: var(--s1); border: none;
  padding: 12px 14px; font-size: 13px; color: var(--tx);
  font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace;
  outline: none; resize: vertical; line-height: 1.7; box-sizing: border-box; display: block;
}
.uim-md-preview {
  min-height: 280px; border: 0.5px solid var(--bd2); border-radius: 10px;
  padding: 16px; background: var(--s1);
}
.uim-md-empty { color: var(--tx3); font-size: 13px; text-align: center; padding: 40px 0; }

/* ── 笔记选择器 ── */
.uim-note-picker { border: 0.5px solid var(--bd); border-radius: 12px; overflow: hidden; background: var(--s1); }
.uim-note-picker-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 14px; background: var(--s2); border-bottom: 0.5px solid var(--bd);
  font-size: 12px; font-weight: 600; color: var(--tx);
}
.uim-close-sm {
  width: 22px; height: 22px; border-radius: 6px; border: none;
  background: var(--s3); color: var(--tx3); cursor: pointer; font-size: 10px;
  display: flex; align-items: center; justify-content: center;
}
.uim-note-filter {
  display: flex; align-items: center; gap: 6px; padding: 8px 12px;
  border-bottom: 0.5px solid var(--bd); flex-wrap: wrap;
}
.uim-note-filter-btn {
  padding: 3px 10px; border-radius: 6px; border: 0.5px solid var(--bd2);
  background: none; font-size: 11px; color: var(--tx3); cursor: pointer;
  font-family: var(--fn); transition: all 0.12s; white-space: nowrap;
}
.uim-note-filter-btn.on {
  background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); border-color: rgba(245,158,11,.25);
}
.uim-note-filter-btn:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.uim-note-search-wrap { flex: 1; min-width: 120px; }
.uim-note-search-input { padding: 5px 10px; font-size: 11.5px; }
.uim-note-list { max-height: 240px; overflow-y: auto; }
.uim-note-loading, .uim-note-empty { text-align: center; padding: 24px; color: var(--tx3); font-size: 12px; }
.uim-note-item {
  padding: 10px 14px; border-bottom: 0.5px solid var(--bd); cursor: pointer; transition: background 0.12s;
}
.uim-note-item:last-child { border-bottom: none; }
.uim-note-item:hover { background: var(--s2); }
.uim-note-item-left { display: flex; align-items: center; gap: 7px; margin-bottom: 3px; }
.uim-note-item-title { font-size: 13px; font-weight: 600; color: var(--tx); }
.uim-note-type-badge { font-size: 10px; padding: 1px 6px; border-radius: 4px; flex-shrink: 0; font-weight: 500; }
.uim-note-type-badge.markdown { background: rgba(99, 179, 237, 0.12); color: #63b3ed; border: 0.5px solid rgba(99, 179, 237, 0.2); }
.uim-note-type-badge.latex { background: rgba(154, 117, 230, 0.12); color: #9a75e6; border: 0.5px solid rgba(154, 117, 230, 0.25); }
.uim-note-item-meta { display: flex; gap: 10px; font-size: 10.5px; color: var(--tx3); margin-bottom: 4px; }
.uim-note-item-preview {
  font-size: 11.5px; color: var(--tx3); line-height: 1.5;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}

/* ── 文件拖拽上传区 ── */
.uim-dropzone {
  border: 1.5px dashed var(--bd2); border-radius: 12px; padding: 28px 20px;
  text-align: center; cursor: pointer; transition: all 0.2s; background: var(--s1);
}
.uim-dropzone:hover, .uim-dropzone.dragging {
  border-color: var(--amber, #f59e0b); background: rgba(245, 158, 11, 0.04);
}
.uim-dropzone.uploading { border-color: var(--amber, #f59e0b); opacity: 0.7; cursor: wait; }
.uim-dropzone-inner { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.uim-dropzone-icon { font-size: 32px; }
.uim-dropzone-text { font-size: 13px; color: var(--tx2); }
.uim-dropzone-link { color: var(--amber, #f59e0b); text-decoration: underline; cursor: pointer; }
.uim-dropzone-hint { font-size: 11px; color: var(--tx3); }
.uim-dropzone-spinner {
  width: 24px; height: 24px; border: 2px solid var(--bd2); border-top-color: var(--amber, #f59e0b);
  border-radius: 50%; animation: uim-spin 0.6s linear infinite;
}
@keyframes uim-spin { to { transform: rotate(360deg); } }

/* ── 已上传文件列表 ── */
.uim-file-list {
  border: 0.5px solid var(--bd); border-radius: 10px; overflow: hidden; margin-top: 8px;
}
.uim-file-list-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px; background: var(--s2); border-bottom: 0.5px solid var(--bd);
  font-size: 11.5px; font-weight: 600; color: var(--tx);
}
.uim-file-total-size { font-weight: 400; color: var(--tx3); }
.uim-file-item {
  display: flex; align-items: center; gap: 8px; padding: 7px 12px;
  border-bottom: 0.5px solid var(--bd); transition: background 0.1s;
}
.uim-file-item:last-child { border-bottom: none; }
.uim-file-item:hover { background: var(--s2); }
.uim-file-icon { font-size: 14px; flex-shrink: 0; }
.uim-file-name { font-size: 12.5px; color: var(--tx); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uim-file-size { font-size: 10.5px; color: var(--tx3); flex-shrink: 0; }
.uim-file-remove {
  width: 20px; height: 20px; border-radius: 5px; border: none; background: none;
  color: var(--tx3); cursor: pointer; font-size: 10px; display: flex; align-items: center;
  justify-content: center; transition: all 0.12s; flex-shrink: 0;
}
.uim-file-remove:hover { background: rgba(239,68,68,.15); color: #ef4444; }

/* ── 下载限制卡片 ── */
.uim-access-modes { display: flex; flex-direction: column; gap: 8px; }
.uim-access-card {
  display: flex; align-items: center; gap: 12px; padding: 12px 14px;
  border: 0.5px solid var(--bd2); border-radius: 10px; cursor: pointer;
  transition: all 0.15s; background: var(--s1);
}
.uim-access-card:hover { border-color: var(--bd); background: var(--s2); }
.uim-access-card.on { border-color: var(--amber, #f59e0b); background: rgba(245, 158, 11, 0.06); }
.uim-access-card-icon { font-size: 22px; flex-shrink: 0; }
.uim-access-card-body { flex: 1; }
.uim-access-card-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 2px; }
.uim-access-card-desc { font-size: 11.5px; color: var(--tx3); line-height: 1.4; }
.uim-access-radio {
  width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--bd2);
  flex-shrink: 0; transition: all 0.15s; position: relative;
}
.uim-access-radio.checked {
  border-color: var(--amber, #f59e0b); background: var(--amber, #f59e0b);
}
.uim-access-radio.checked::after {
  content: ''; position: absolute; top: 3px; left: 3px; width: 7px; height: 7px;
  border-radius: 50%; background: #000;
}

/* ── 价格输入 ── */
.uim-price-row { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.uim-price-input-wrap { display: flex; align-items: center; gap: 0; }
.uim-price-prefix {
  padding: 8px 10px; background: var(--s3); border: 0.5px solid var(--bd2);
  border-right: none; border-radius: 8px 0 0 8px; font-size: 13px; color: var(--tx2);
  font-weight: 600;
}
.uim-price-input { border-radius: 0 8px 8px 0; max-width: 160px; }

/* ── App 容器配置 ── */
.uim-container-config { display: flex; flex-direction: column; gap: 14px; }
.uim-code-upload-area { display: flex; align-items: center; gap: 10px; }
.uim-code-upload-btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;
  border: 1.5px dashed var(--bd2); border-radius: 10px; background: var(--s1);
  font-size: 13px; color: var(--tx2); cursor: pointer; transition: all 0.15s;
  font-family: var(--fn);
}
.uim-code-upload-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }
.uim-code-upload-btn.uploading { opacity: 0.6; cursor: wait; }
.uim-code-uploaded {
  display: flex; align-items: center; gap: 8px; padding: 10px 14px;
  background: rgba(34, 197, 94, 0.08); border: 0.5px solid rgba(34, 197, 94, 0.25);
  border-radius: 10px;
}
.uim-code-uploaded-icon { font-size: 18px; }
.uim-code-uploaded-text { font-size: 13px; color: #22c55e; font-weight: 500; }
.uim-code-uploaded-clear {
  margin-left: auto; padding: 3px 10px; border-radius: 6px;
  border: 0.5px solid var(--bd2); background: var(--s2); font-size: 11px;
  color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all 0.12s;
}
.uim-code-uploaded-clear:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }
.uim-env-list { display: flex; flex-direction: column; gap: 6px; }
.uim-env-row { display: flex; align-items: center; gap: 6px; }
.uim-env-key { flex: 1; max-width: 160px; font-family: monospace; }
.uim-env-eq { color: var(--tx3); font-size: 13px; font-weight: 600; flex-shrink: 0; }
.uim-env-val { flex: 2; font-family: monospace; }
.uim-add-env-btn {
  display: inline-flex; align-items: center; gap: 4px; padding: 5px 12px;
  border: 0.5px dashed var(--bd2); border-radius: 7px; background: none;
  font-size: 12px; color: var(--tx3); cursor: pointer; font-family: var(--fn);
  transition: all 0.12s; margin-top: 4px; width: fit-content;
}
.uim-add-env-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }

/* ── 高级配置 ── */
.uim-info-box {
  display: flex; gap: 10px; padding: 12px 14px;
  background: rgba(245, 158, 11, 0.08); border: 0.5px solid rgba(245, 158, 11, 0.2);
  border-radius: 10px;
}
.uim-info-icon { font-size: 16px; flex-shrink: 0; line-height: 1.5; }
.uim-info-text { font-size: 12px; color: var(--tx2); line-height: 1.6; }

/* ── 底部 ── */
.uim-footer {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 20px; border-top: 0.5px solid var(--bd); flex-shrink: 0; background: var(--s1);
}
.uim-footer-right { display: flex; gap: 8px; }

/* ── Markdown/LaTeX 渲染样式 ── */
.rendered-intro :deep(h1) { font-size: 18px; font-weight: 700; color: var(--tx); margin: 20px 0 10px; }
.rendered-intro :deep(h2) { font-size: 15px; font-weight: 600; color: var(--tx); margin: 18px 0 8px; }
.rendered-intro :deep(h3) { font-size: 13px; font-weight: 600; color: var(--tx); margin: 14px 0 6px; }
.rendered-intro :deep(p) { font-size: 13px; color: var(--tx2); line-height: 1.8; margin-bottom: 10px; }
.rendered-intro :deep(ul), .rendered-intro :deep(ol) { padding-left: 20px; margin-bottom: 12px; }
.rendered-intro :deep(li) { font-size: 13px; color: var(--tx2); line-height: 1.7; margin-bottom: 3px; }
.rendered-intro :deep(code) { background: var(--s3); padding: 1px 5px; border-radius: 4px; font-size: 12px; font-family: monospace; }
.rendered-intro :deep(pre) { background: var(--s3); border-radius: 8px; padding: 12px; overflow-x: auto; margin-bottom: 12px; }
.rendered-intro :deep(blockquote) { border-left: 3px solid var(--amber, #f59e0b); padding-left: 12px; color: var(--tx3); margin: 10px 0; font-style: italic; }
.rendered-intro :deep(a) { color: var(--al); text-decoration: underline; text-underline-offset: 2px; }
.rendered-intro :deep(table) { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px; }
.rendered-intro :deep(th), .rendered-intro :deep(td) { padding: 6px 10px; border: 0.5px solid var(--bd); text-align: left; }
.rendered-intro :deep(th) { background: var(--s2); font-weight: 600; color: var(--tx); }
.rendered-intro :deep(td) { color: var(--tx2); }
.rendered-intro :deep(hr) { border: none; border-top: 0.5px solid var(--bd); margin: 16px 0; }
.rendered-intro :deep(.katex-display) { overflow-x: auto; padding: 8px 0; }
.rendered-intro :deep(.katex) { font-size: 1em; }

/* ── 响应式 ── */
@media (max-width: 640px) {
  .uim-modal { max-height: 95vh; border-radius: 12px; }
  .uim-field-row { flex-direction: column; }
  .uim-steps { gap: 2px; }
  .uim-step { font-size: 11px; padding: 4px 8px; }
  .uim-intro-toolbar { flex-direction: column; align-items: flex-start; }
  .uim-note-filter { gap: 4px; }
  .uim-access-modes { gap: 6px; }
}
</style>
