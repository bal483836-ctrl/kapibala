<!-- 中文：通用发布弹窗。一站式支持模型/数据集/工具/技能/MCP/服务等多种内容类型发布。 -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ModelApi, DatasetApi, SkillApi, McpApi, ServiceApi, NoteApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { renderMarkdown } from '@/utils/markdown'
import type { Note } from '@/types'

const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

// ── 资源类型配置 ──────────────────────────────────────────────────────────────
type ResourceKind = 'model' | 'dataset' | 'skill' | 'mcp' | 'service'

interface KindConfig {
  icon: string
  label: string
  desc: string
  nameLabel: string
  namePlaceholder: string
  descPlaceholder: string
  categories: string[]
  extraFields: string[]   // 该类型特有的字段
}

const kindConfigs: Record<ResourceKind, KindConfig> = {
  model: {
    icon: '🧠', label: '发布模型', desc: '上传并分享你的 AI 模型',
    nameLabel: '模型名称', namePlaceholder: '例如：Qwen2.5-72B-Instruct',
    descPlaceholder: '描述模型的架构、训练数据、适用场景...',
    categories: ['Text Generation', 'Image Generation', 'Audio', 'Multimodal', 'NLP', 'Computer Vision', 'Reinforcement Learning', '其他'],
    extraFields: ['framework', 'modelSize', 'license'],
  },
  dataset: {
    icon: '📦', label: '发布数据集', desc: '分享高质量数据集',
    nameLabel: '数据集名称', namePlaceholder: '例如：Chinese-SFT-500K',
    descPlaceholder: '描述数据集的内容、格式、规模、用途...',
    categories: ['SFT', 'RLHF', 'Pre-training', 'RAG', 'Vision', 'Audio', 'Benchmark', '其他'],
    extraFields: ['dataSize', 'format', 'license'],
  },
  skill: {
    icon: '🧩', label: '发布 Skill', desc: '分享可复用的 AI 技能',
    nameLabel: 'Skill 名称', namePlaceholder: '例如：RAG Pipeline Builder',
    descPlaceholder: '描述这个 Skill 的功能、使用场景...',
    categories: ['RAG', 'Agent', 'Prompt', 'Workflow', 'Code', 'Data', '其他'],
    extraFields: ['prompt', 'examples'],
  },
  mcp: {
    icon: '🔌', label: '发布 MCP Server', desc: '分享 Model Context Protocol 服务',
    nameLabel: 'MCP Server 名称', namePlaceholder: '例如：FileSystem MCP',
    descPlaceholder: '描述 MCP Server 的功能、支持的操作...',
    categories: ['文件系统', '浏览器', '数据库', '搜索', 'API 代理', '开发工具', '其他'],
    extraFields: ['serverUrl', 'capabilities'],
  },
  service: {
    icon: '💼', label: '发布服务', desc: '提供 AI 相关专业服务',
    nameLabel: '服务标题', namePlaceholder: '例如：LLM 微调 1v1 辅导',
    descPlaceholder: '描述服务内容、交付物、你的资质...',
    categories: ['模型部署', 'AI 开发', '数据标注', '培训咨询', '代码审查', '系统设计', '其他'],
    extraFields: ['price', 'responseTime'],
  },
}

// ── Props ─────────────────────────────────────────────────────────────────────
const props = defineProps<{
  resourceKind: ResourceKind
}>()

const emit = defineEmits<{
  close: []
  created: [id: string]
}>()

const cfg = computed(() => kindConfigs[props.resourceKind])

// ── 编辑模式 ──────────────────────────────────────────────────────────────────
type IntroMode = 'markdown' | 'latex'
const introMode = ref<IntroMode>('markdown')

// ── 通用表单字段 ──────────────────────────────────────────────────────────────
const name = ref('')
const tagline = ref('')
const description = ref('')
const introContent = ref('')
const category = ref('')
const tagsRaw = ref('')
const icon = ref('')
const iconUrl = ref('')
const license = ref('')

// ── 模型特有字段 ──────────────────────────────────────────────────────────────
const framework = ref('PyTorch')
const modelSize = ref('')

// ── 数据集特有字段 ──────────────────────────────────────────────────────────
const dataSize = ref('')
const dataFormat = ref('JSONL')

// ── Skill 特有字段 ──────────────────────────────────────────────────────────
const prompt = ref('')
const examples = ref('')

// ── MCP 特有字段 ──────────────────────────────────────────────────────────
const serverUrl = ref('')
const capabilities = ref('')

// ── Service 特有字段 ──────────────────────────────────────────────────────
const price = ref<number>(0)
const responseTime = ref('24小时内')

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
  if (!file.type.startsWith('image/')) { ui.toast('请选择图片文件', 'warning'); return }
  if (file.size > 5 * 1024 * 1024) { ui.toast('图标文件不能超过 5MB', 'warning'); return }
  iconUploading.value = true
  try {
    const res = await NoteApi.uploadAttachmentFile(file)
    iconUrl.value = res.url
    icon.value = ''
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
  iconUrl.value = ''
  showIconPicker.value = false
}

function clearUploadedIcon() { iconUrl.value = ''; icon.value = cfg.value.icon }

const displayIcon = computed(() => iconUrl.value ? '' : (icon.value || cfg.value.icon))

// ── 文件上传 ──────────────────────────────────────────────────────────────────
interface UploadedFile { id: string; name: string; url: string; size: number }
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

function fileIconFor(n: string): string {
  const ext = n.split('.').pop()?.toLowerCase() || ''
  const map: Record<string, string> = {
    py: '🐍', js: '📜', ts: '📜', json: '📋', md: '📝', txt: '📄',
    csv: '📊', yaml: '⚙️', yml: '⚙️', toml: '⚙️', sh: '💻',
    png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', svg: '🖼', webp: '🖼',
    mp4: '🎬', mp3: '🎵', wav: '🎵', zip: '📦', tar: '📦', gz: '📦',
    pdf: '📕', html: '🌐', css: '🎨', ipynb: '📓',
    pt: '🧠', onnx: '🧠', safetensors: '🧠', bin: '🧠', h5: '🧠',
    parquet: '📊', arrow: '📊',
  }
  return map[ext] || '📄'
}

async function uploadFiles(fileList: FileList | File[]) {
  const files = Array.from(fileList)
  if (!files.length) return
  fileUploading.value = true
  let ok = 0
  for (const file of files) {
    try {
      const res = await NoteApi.uploadAttachmentFile(file)
      uploadedFiles.value.push({ id: res.id, name: file.name, url: res.url, size: res.size || file.size })
      ok++
    } catch (err: any) {
      ui.toast(`上传 ${file.name} 失败`, 'warning')
    }
  }
  fileUploading.value = false
  if (ok > 0) ui.toast(`成功上传 ${ok} 个文件`, 'success')
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function onFileInputChange(evt: Event) {
  const files = (evt.target as HTMLInputElement).files
  if (files) uploadFiles(files)
}
function onDrop(evt: DragEvent) {
  dragOver.value = false
  if (evt.dataTransfer?.files) uploadFiles(evt.dataTransfer.files)
}
function removeFile(idx: number) { uploadedFiles.value.splice(idx, 1) }
const totalUploadSize = computed(() => uploadedFiles.value.reduce((s, f) => s + f.size, 0))

// ── LaTeX 渲染 ──────────────────────────────────────────────────────────────
function renderLatexPreview(input: string): string {
  const raw = input || ''
  const bodyMatch = raw.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)
  let body = bodyMatch ? bodyMatch[1] : raw
  const preamble = raw.split(/\\begin\{document\}/)[0] || ''
  const titleP = preamble.match(/\\title\*?\s*\{([^{}]+)\}/)?.[1] || ''
  const authorP = preamble.match(/\\author\*?\s*\{([^{}]+)\}/)?.[1] || ''

  interface Slot { kind: 'display' | 'inline' | 'verbatim'; content: string }
  const slots: Slot[] = []
  const slot = (kind: Slot['kind'], content: string) => { const i = slots.length; slots.push({ kind, content }); return ` MATH${i} ` }

  body = body.replace(/\\begin\{(equation\*?|align\*?|aligned|gather\*?|multline\*?|displaymath|split|cases)\}([\s\S]*?)\\end\{\1\}/g, (_m, env: string, inner: string) => {
    const n = env.replace(/\*$/, ''); const b = inner.trim()
    const map: Record<string, string> = { align: 'aligned', aligned: 'aligned', gather: 'gathered', multline: 'aligned', cases: 'cases', split: 'aligned' }
    return slot('display', map[n] ? `\\begin{${map[n]}}${b}\\end{${map[n]}}` : b)
  })
  body = body.replace(/\\\[([\s\S]*?)\\\]/g, (_m, i: string) => slot('display', i.trim()))
  body = body.replace(/\$\$([\s\S]+?)\$\$/g, (_m, i: string) => slot('display', i.trim()))
  body = body.replace(/\\\(([\s\S]*?)\\\)/g, (_m, i: string) => slot('inline', i.trim()))
  body = body.replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_m, p: string, i: string) => p + slot('inline', i.trim()))
  body = body.replace(/\\begin\{(verbatim|lstlisting)\}([\s\S]*?)\\end\{\1\}/g, (_m, _e: string, i: string) => slot('verbatim', i))

  let md = body
    .replace(/\\maketitle/g, '').replace(/\\tableofcontents/g, '')
    .replace(/\\newpage|\\clearpage|\\pagebreak/g, '\n\n').replace(/\\noindent/g, '')
    .replace(/\\par\b/g, '\n\n').replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(/\\section\*?\s*\{([^{}]+)\}/g, '\n# $1\n')
    .replace(/\\subsection\*?\s*\{([^{}]+)\}/g, '\n## $1\n')
    .replace(/\\subsubsection\*?\s*\{([^{}]+)\}/g, '\n### $1\n')
    .replace(/\\textbf\s*\{([^{}]+)\}/g, '**$1**')
    .replace(/\\textit\s*\{([^{}]+)\}/g, '*$1*')
    .replace(/\\emph\s*\{([^{}]+)\}/g, '*$1*')
    .replace(/\\texttt\s*\{([^{}]+)\}/g, '`$1`')
    .replace(/\\href\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '[$2]($1)')
    .replace(/\\url\s*\{([^{}]+)\}/g, '<$1>')
    .replace(/\\begin\{itemize\}/g, '\n').replace(/\\end\{itemize\}/g, '\n')
    .replace(/\\begin\{enumerate\}/g, '\n').replace(/\\end\{enumerate\}/g, '\n')
    .replace(/\\item\s*\[([^\]]+)\]\s*/g, '\n- **$1** ').replace(/\\item\s+/g, '\n- ')
    .replace(/\\begin\{(quote|quotation|abstract)\}/g, '\n> ').replace(/\\end\{(quote|quotation|abstract)\}/g, '\n')
    .replace(/\\\\(?:\[[^\]]*\])?/g, '  \n')
    .replace(/\\(usepackage|documentclass|setlength|renewcommand|newcommand|providecommand|setcounter|pagestyle|geometry)(\[[^\]]*\])?\s*\{[^{}]*\}/g, '')
    .replace(/\\&/g, '&').replace(/\\%/g, '%').replace(/\\_/g, '_').replace(/\\#/g, '#')
    .replace(/\\\$/g, '$').replace(/\\\{/g, '{').replace(/\\\}/g, '}')
    .replace(/~/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

  const header: string[] = []
  if (titleP) header.push(`# ${titleP.trim()}`)
  if (authorP) header.push(`*${authorP.trim()}*`)
  if (header.length) md = `${header.join('\n\n')}\n\n${md}`

  md = md.replace(/ MATH(\d+)(?= |\n|$)/gm, (_m, idx: string) => {
    const s = slots[Number(idx)]
    if (!s) return ''
    if (s.kind === 'display') return `\n\n$$\n${s.content}\n$$\n\n`
    if (s.kind === 'inline') return `$${s.content}$`
    return `\n\n\`\`\`\n${s.content}\n\`\`\`\n\n`
  })

  if (!md) return `<p style="color:var(--tx3);font-style:italic">请在 \\begin{document} 和 \\end{document} 之间添加内容</p>`
  return renderMarkdown(md)
}

const previewHtml = computed(() => {
  if (!introContent.value.trim()) return ''
  return introMode.value === 'latex' ? renderLatexPreview(introContent.value) : renderMarkdown(introContent.value)
})

const LATEX_STARTER = `\\documentclass{article}
\\usepackage{amsmath}
\\usepackage[UTF8]{ctex}

\\title{项目标题}
\\author{作者}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{介绍}

在这里介绍...

\\section{特性}

\\begin{itemize}
  \\item 特性一
  \\item 特性二
\\end{itemize}

\\end{document}`

function switchMode(mode: IntroMode) {
  if (mode === introMode.value) return
  if (!introContent.value.trim()) introContent.value = mode === 'latex' ? LATEX_STARTER : ''
  introMode.value = mode
  showPreview.value = false
}

// ── 工具栏 ──────────────────────────────────────────────────────────────────
const latexSnippets = [
  { label: '§', title: '章节', text: '\\section{标题}\n' },
  { label: '§§', title: '小节', text: '\\subsection{小节}\n' },
  { label: 'B', title: '粗体', text: '\\textbf{文字}' },
  { label: 'I', title: '斜体', text: '\\textit{文字}' },
  { label: '$', title: '行内公式', text: '$公式$' },
  { label: '$$', title: '显示公式', text: '\n\\begin{equation}\n  \n\\end{equation}\n' },
  { label: '≡', title: '列表', text: '\n\\begin{itemize}\n  \\item 项目\n\\end{itemize}\n' },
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
function insertSnippet(text: string) { introContent.value += text }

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
  if (noteFilterMode.value !== 'all') list = list.filter(n => getNoteType(n) === noteFilterMode.value)
  if (noteSearch.value.trim()) {
    const q = noteSearch.value.toLowerCase()
    list = list.filter(n => n.title.toLowerCase().includes(q) || (n.contentMarkdown || '').toLowerCase().includes(q))
  }
  return list
})

async function openNotePicker() {
  showNotePicker.value = true
  if (notes.value.length) return
  notesLoading.value = true
  try { const list = await NoteApi.list(); notes.value = Array.isArray(list) ? list : [] }
  catch { ui.toast('笔记加载失败', 'warning') }
  finally { notesLoading.value = false }
}

function pickNote(note: Note) {
  const type = getNoteType(note)
  introMode.value = type
  introContent.value = note.contentMarkdown || ''
  if (!name.value && note.title) name.value = note.title
  showNotePicker.value = false
  showPreview.value = false
  ui.toast(`已从${type === 'latex' ? ' LaTeX ' : ' Markdown '}笔记导入`, 'success')
}

// ── 图标 emoji ──────────────────────────────────────────────────────────────
const defaultEmojis = ['🧠', '📦', '🧩', '🔌', '💼', '🤖', '🎨', '🎵', '🎬', '📊', '🛠', '📚', '🎮', '💻', '🌐', '🔬', '🚀', '⚡', '🎯', '🔮']
const showIconPicker = ref(false)

// ── 提交 ──────────────────────────────────────────────────────────────────────
const submitting = ref(false)

function normalizeTags(raw: string): string[] {
  return raw.split(/[,，\s]+/).map(t => t.trim()).filter(Boolean)
}
function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[\u4e00-\u9fa5]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `item-${Date.now()}`
}

const canSubmit = computed(() => name.value.trim().length >= 2 && description.value.trim().length >= 5)

async function submit() {
  if (!canSubmit.value || submitting.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  submitting.value = true

  try {
    const tags = normalizeTags(tagsRaw.value)
    const extraTags = introMode.value === 'latex' ? ['__intro:latex'] : []
    const allTags = [...tags, ...extraTags]
    const fullDesc = buildFullDescription()
    let createdId = ''

    if (props.resourceKind === 'model') {
      createdId = (await ModelApi.create({
        name: slugify(name.value.trim()),
        displayName: name.value.trim(),
        description: fullDesc,
        framework: framework.value || undefined,
        license: license.value || undefined,
        size: modelSize.value || undefined,
        tags: allTags,
      } as any)).id
    } else if (props.resourceKind === 'dataset') {
      createdId = (await DatasetApi.create({
        name: name.value.trim(),
        description: fullDesc,
        size: dataSize.value || undefined,
        license: license.value || undefined,
        tags: allTags,
      })).id
    } else if (props.resourceKind === 'skill') {
      createdId = (await SkillApi.create({
        name: name.value.trim(),
        description: fullDesc,
        category: category.value || 'general',
        prompt: prompt.value || description.value.trim(),
        examples: examples.value ? examples.value.split('\n').filter(Boolean) : [],
        tags: allTags,
      })).id
    } else if (props.resourceKind === 'mcp') {
      createdId = (await McpApi.create({
        name: name.value.trim(),
        slug: slugify(name.value.trim()),
        description: fullDesc,
        url: serverUrl.value || `https://example.com/${slugify(name.value)}`,
        capabilities: capabilities.value ? capabilities.value.split(/[,，\s]+/).filter(Boolean) : allTags.slice(0, 6),
        tags: allTags,
      })).id
    } else if (props.resourceKind === 'service') {
      const res = await ServiceApi.create({
        title: name.value.trim(),
        description: fullDesc,
        category: category.value || '其他',
        price: price.value || 0,
        cover: iconUrl.value || undefined,
        tags: allTags,
        responseTime: responseTime.value || '24小时内',
      } as any)
      createdId = res.id
    }

    ui.toast(`${cfg.value.label}成功，等待审核后将在社区展示`, 'success')
    emit('created', createdId)
    emit('close')

    // 跳转到详情页
    const routeMap: Record<ResourceKind, string> = {
      model: 'model', dataset: 'dataset', skill: 'skill', mcp: 'mcp', service: 'service'
    }
    if (createdId) router.push(`/plaza/${routeMap[props.resourceKind]}/${createdId}`)
  } catch (error: any) {
    ui.toast(error?.message || '提交失败，请稍后重试', 'warning')
  } finally {
    submitting.value = false
  }
}

function buildFullDescription(): string {
  const parts: string[] = [description.value.trim()]
  // 附加 intro 内容
  if (introContent.value.trim()) {
    parts.push('\n\n---\n\n')
    parts.push(introContent.value.trim())
  }
  // 附加文件链接
  if (uploadedFiles.value.length) {
    parts.push('\n\n---\n\n**附件文件：**\n')
    for (const f of uploadedFiles.value) {
      parts.push(`- 📎 [${f.name}](${f.url})（${humanSize(f.size)}）`)
    }
  }
  return parts.join('')
}

function close() { emit('close') }

function goStep(s: 'basic' | 'intro' | 'advanced') {
  if (s !== 'basic' && !name.value.trim()) { ui.toast('请先填写名称', 'warning'); return }
  step.value = s
}

// 初始化默认图标
watch(() => props.resourceKind, () => {
  icon.value = cfg.value.icon
}, { immediate: true })
</script>

<template>
  <teleport to="body">
    <div class="upm-overlay" @click.self="close">
      <div class="upm-modal">
        <!-- 头部 -->
        <div class="upm-header">
          <div class="upm-header-left">
            <span v-if="iconUrl" class="upm-icon-img-wrap"><img :src="iconUrl" class="upm-icon-img" alt="icon" /></span>
            <span v-else class="upm-icon">{{ displayIcon }}</span>
            <div>
              <div class="upm-title">{{ cfg.label }}</div>
              <div class="upm-sub">{{ cfg.desc }}</div>
            </div>
          </div>
          <button class="upm-close" @click="close">✕</button>
        </div>

        <!-- 步骤导航 -->
        <div class="upm-steps">
          <button class="upm-step" :class="{ on: step === 'basic' }" @click="goStep('basic')">
            <span class="upm-step-num">1</span> 基本信息
          </button>
          <span class="upm-step-arrow">›</span>
          <button class="upm-step" :class="{ on: step === 'intro' }" @click="goStep('intro')">
            <span class="upm-step-num">2</span> 介绍内容
          </button>
          <span class="upm-step-arrow">›</span>
          <button class="upm-step" :class="{ on: step === 'advanced' }" @click="goStep('advanced')">
            <span class="upm-step-num">3</span> 文件与配置
          </button>
        </div>

        <!-- 内容区 -->
        <div class="upm-body">

          <!-- ── 步骤 1：基本信息 ── -->
          <div v-show="step === 'basic'" class="upm-section">
            <!-- 图标 -->
            <div class="upm-field">
              <label class="upm-label">图标</label>
              <div class="upm-icon-area">
                <div class="upm-icon-preview" @click="showIconPicker = !showIconPicker">
                  <img v-if="iconUrl" :src="iconUrl" class="upm-icon-preview-img" alt="icon" />
                  <span v-else class="upm-icon-preview-emoji">{{ displayIcon }}</span>
                </div>
                <div class="upm-icon-actions">
                  <button class="upm-icon-action-btn" @click="showIconPicker = !showIconPicker">😀 选择 Emoji</button>
                  <button class="upm-icon-action-btn" :disabled="iconUploading" @click="iconInputRef?.click()">
                    {{ iconUploading ? '上传中...' : '📤 上传图标' }}
                  </button>
                  <button v-if="iconUrl" class="upm-icon-action-btn upm-clear" @click="clearUploadedIcon">✕ 清除</button>
                  <input ref="iconInputRef" type="file" accept="image/*" hidden @change="pickIcon" />
                </div>
                <div class="upm-hint">支持 PNG/JPG/SVG/WebP，最大 5MB</div>
                <div v-if="showIconPicker" class="upm-icon-picker">
                  <span v-for="ic in defaultEmojis" :key="ic" class="upm-icon-opt" :class="{ on: icon === ic && !iconUrl }" @click="selectEmoji(ic)">{{ ic }}</span>
                </div>
              </div>
            </div>

            <!-- 名称 -->
            <div class="upm-field">
              <label class="upm-label">{{ cfg.nameLabel }} <span class="upm-req">*</span></label>
              <input class="upm-input" v-model="name" :placeholder="cfg.namePlaceholder" maxlength="80" />
              <div class="upm-hint">{{ name.length }}/80</div>
            </div>

            <!-- 一句话介绍 -->
            <div class="upm-field">
              <label class="upm-label">一句话介绍</label>
              <input class="upm-input" v-model="tagline" placeholder="用一句话描述..." maxlength="120" />
            </div>

            <!-- 详细描述 -->
            <div class="upm-field">
              <label class="upm-label">详细描述 <span class="upm-req">*</span></label>
              <textarea class="upm-textarea" v-model="description" :placeholder="cfg.descPlaceholder" rows="4" maxlength="2000"></textarea>
              <div class="upm-hint">{{ description.length }}/2000</div>
            </div>

            <!-- 分类 + 特有字段 -->
            <div class="upm-field-row">
              <div class="upm-field">
                <label class="upm-label">分类</label>
                <select class="upm-select" v-model="category">
                  <option value="">请选择分类</option>
                  <option v-for="cat in cfg.categories" :key="cat" :value="cat">{{ cat }}</option>
                </select>
              </div>

              <!-- 模型：框架 -->
              <div v-if="resourceKind === 'model'" class="upm-field">
                <label class="upm-label">框架</label>
                <select class="upm-select" v-model="framework">
                  <option v-for="f in ['PyTorch', 'TensorFlow', 'JAX', 'ONNX', 'Safetensors', '其他']" :key="f" :value="f">{{ f }}</option>
                </select>
              </div>

              <!-- 数据集：格式 -->
              <div v-if="resourceKind === 'dataset'" class="upm-field">
                <label class="upm-label">数据格式</label>
                <select class="upm-select" v-model="dataFormat">
                  <option v-for="f in ['JSONL', 'CSV', 'Parquet', 'Arrow', 'JSON', 'TXT', '其他']" :key="f" :value="f">{{ f }}</option>
                </select>
              </div>

              <!-- 服务：响应时间 -->
              <div v-if="resourceKind === 'service'" class="upm-field">
                <label class="upm-label">响应时间</label>
                <select class="upm-select" v-model="responseTime">
                  <option v-for="t in ['1小时内', '6小时内', '24小时内', '48小时内', '一周内']" :key="t" :value="t">{{ t }}</option>
                </select>
              </div>
            </div>

            <!-- 模型：参数量 -->
            <div v-if="resourceKind === 'model'" class="upm-field">
              <label class="upm-label">模型参数量</label>
              <input class="upm-input" v-model="modelSize" placeholder="例如：7B, 13B, 72B, MoE" />
            </div>

            <!-- 数据集：数据量 -->
            <div v-if="resourceKind === 'dataset'" class="upm-field">
              <label class="upm-label">数据规模</label>
              <input class="upm-input" v-model="dataSize" placeholder="例如：500K rows, 10GB" />
            </div>

            <!-- Skill：Prompt -->
            <div v-if="resourceKind === 'skill'" class="upm-field">
              <label class="upm-label">Skill Prompt</label>
              <textarea class="upm-textarea" v-model="prompt" placeholder="输入 Skill 的核心 Prompt..." rows="3"></textarea>
            </div>

            <!-- Skill：示例 -->
            <div v-if="resourceKind === 'skill'" class="upm-field">
              <label class="upm-label">使用示例（每行一个）</label>
              <textarea class="upm-textarea" v-model="examples" placeholder="示例 1\n示例 2" rows="2"></textarea>
            </div>

            <!-- MCP：服务地址 -->
            <div v-if="resourceKind === 'mcp'" class="upm-field">
              <label class="upm-label">Server URL</label>
              <input class="upm-input" v-model="serverUrl" placeholder="https://mcp-server.example.com" />
            </div>

            <!-- MCP：Capabilities -->
            <div v-if="resourceKind === 'mcp'" class="upm-field">
              <label class="upm-label">Capabilities（逗号分隔）</label>
              <input class="upm-input" v-model="capabilities" placeholder="read, write, list, search" />
            </div>

            <!-- 服务：价格 -->
            <div v-if="resourceKind === 'service'" class="upm-field">
              <label class="upm-label">服务定价 (¥)</label>
              <div class="upm-price-input-wrap">
                <span class="upm-price-prefix">¥</span>
                <input class="upm-input upm-price-input" type="number" v-model.number="price" min="0" step="1" placeholder="0" />
              </div>
            </div>

            <!-- 许可证（模型/数据集） -->
            <div v-if="resourceKind === 'model' || resourceKind === 'dataset'" class="upm-field">
              <label class="upm-label">许可证</label>
              <select class="upm-select" v-model="license">
                <option value="">请选择</option>
                <option v-for="l in ['MIT', 'Apache-2.0', 'GPL-3.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'CC-BY-NC-4.0', 'LLaMA', '商业授权', '其他']" :key="l" :value="l">{{ l }}</option>
              </select>
            </div>

            <!-- 标签 -->
            <div class="upm-field">
              <label class="upm-label">标签</label>
              <input class="upm-input" v-model="tagsRaw" placeholder="用逗号或空格分隔" />
              <div class="upm-hint">多个标签用逗号或空格分隔</div>
            </div>
          </div>

          <!-- ── 步骤 2：介绍内容 ── -->
          <div v-show="step === 'intro'" class="upm-section">
            <div class="upm-intro-toolbar">
              <div class="upm-mode-switch">
                <button class="upm-mode-btn" :class="{ on: introMode === 'markdown' }" @click="switchMode('markdown')"><span class="upm-mode-icon">MD</span> Markdown</button>
                <button class="upm-mode-btn" :class="{ on: introMode === 'latex' }" @click="switchMode('latex')"><span class="upm-mode-icon">∑</span> LaTeX</button>
              </div>
              <div class="upm-intro-toolbar-right">
                <button class="upm-note-btn" @click="openNotePicker">📒 从笔记导入</button>
                <div class="upm-preview-toggle">
                  <button :class="{ on: !showPreview }" @click="showPreview = false">编辑</button>
                  <button :class="{ on: showPreview }" @click="showPreview = true">预览</button>
                </div>
              </div>
            </div>

            <div class="upm-mode-hint" :class="introMode">
              <span v-if="introMode === 'markdown'">📝 Markdown 模式 — 支持标题、列表、代码块、行内公式 <code>$...$</code>、显示公式 <code>$$...$$</code></span>
              <span v-else>📐 LaTeX 模式 — 支持完整 LaTeX 语法，数学公式使用 KaTeX 渲染</span>
            </div>

            <div v-if="!showPreview" class="upm-md-editor-wrap">
              <div class="upm-md-toolbar">
                <template v-if="introMode === 'markdown'">
                  <button v-for="s in mdSnippets" :key="s.label" class="upm-md-tool" :title="s.title" @click="insertSnippet(s.text)">{{ s.label }}</button>
                </template>
                <template v-else>
                  <button v-for="s in latexSnippets" :key="s.label" class="upm-md-tool" :title="s.title" @click="insertSnippet(s.text)">{{ s.label }}</button>
                </template>
                <span class="upm-md-tool-sep"></span>
                <span class="upm-md-chars">{{ introContent.length }} 字符</span>
              </div>
              <textarea class="upm-md-textarea" v-model="introContent"
                :placeholder="introMode === 'latex' ? '在此输入 LaTeX 文档...' : '# 介绍\n\n在这里用 Markdown 详细介绍...'"
                rows="16" spellcheck="false"></textarea>
            </div>
            <div v-else class="upm-md-preview">
              <div v-if="previewHtml" class="rendered-intro" v-html="previewHtml"></div>
              <div v-else class="upm-md-empty">暂无内容，请切换到编辑模式输入内容</div>
            </div>

            <!-- 笔记选择器 -->
            <div v-if="showNotePicker" class="upm-note-picker">
              <div class="upm-note-picker-header">
                <span>从笔记导入介绍内容</span>
                <button class="upm-close-sm" @click="showNotePicker = false">✕</button>
              </div>
              <div class="upm-note-filter">
                <button class="upm-note-filter-btn" :class="{ on: noteFilterMode === 'all' }" @click="noteFilterMode = 'all'">全部</button>
                <button class="upm-note-filter-btn" :class="{ on: noteFilterMode === 'markdown' }" @click="noteFilterMode = 'markdown'">📄 Markdown</button>
                <button class="upm-note-filter-btn" :class="{ on: noteFilterMode === 'latex' }" @click="noteFilterMode = 'latex'">📐 LaTeX</button>
                <div class="upm-note-search-wrap">
                  <input v-model="noteSearch" placeholder="搜索笔记..." class="upm-input upm-note-search-input" />
                </div>
              </div>
              <div class="upm-note-list">
                <div v-if="notesLoading" class="upm-note-loading">加载笔记中...</div>
                <div v-else-if="!filteredNotes.length" class="upm-note-empty">{{ notes.length ? '没有匹配的笔记' : '暂无笔记' }}</div>
                <div v-for="note in filteredNotes" :key="note.id" class="upm-note-item" @click="pickNote(note)">
                  <div class="upm-note-item-left">
                    <span class="upm-note-type-badge" :class="getNoteType(note)">{{ getNoteType(note) === 'latex' ? '📐 LaTeX' : '📄 MD' }}</span>
                    <div class="upm-note-item-title">{{ note.title || '无标题' }}</div>
                  </div>
                  <div class="upm-note-item-meta">
                    <span>{{ note.contentMarkdown?.length || 0 }} 字符</span>
                    <span>{{ new Date(note.updatedAt).toLocaleDateString('zh-CN') }}</span>
                  </div>
                  <div class="upm-note-item-preview">{{ (note.contentMarkdown || '').slice(0, 80) }}...</div>
                </div>
              </div>
            </div>
          </div>

          <!-- ── 步骤 3：文件与配置 ── -->
          <div v-show="step === 'advanced'" class="upm-section">
            <!-- 文件上传 -->
            <div class="upm-field">
              <label class="upm-label">项目文件</label>
              <div class="upm-hint" style="margin-bottom:6px">上传相关文件，如代码、权重、数据、文档等</div>
              <div class="upm-dropzone" :class="{ dragging: dragOver, uploading: fileUploading }"
                @dragover.prevent="dragOver = true" @dragleave="dragOver = false"
                @drop.prevent="onDrop" @click="fileInputRef?.click()">
                <div v-if="fileUploading" class="upm-dropzone-inner">
                  <div class="upm-dropzone-spinner"></div>
                  <div class="upm-dropzone-text">正在上传文件...</div>
                </div>
                <div v-else class="upm-dropzone-inner">
                  <div class="upm-dropzone-icon">📁</div>
                  <div class="upm-dropzone-text">拖拽文件到此处，或 <span class="upm-dropzone-link">点击选择文件</span></div>
                  <div class="upm-dropzone-hint">支持任意文件类型，可多选</div>
                </div>
                <input ref="fileInputRef" type="file" multiple hidden @change="onFileInputChange" />
              </div>

              <div v-if="uploadedFiles.length" class="upm-file-list">
                <div class="upm-file-list-header">
                  <span>已上传 {{ uploadedFiles.length }} 个文件</span>
                  <span class="upm-file-total-size">总计 {{ humanSize(totalUploadSize) }}</span>
                </div>
                <div v-for="(file, idx) in uploadedFiles" :key="file.id" class="upm-file-item">
                  <span class="upm-file-icon">{{ fileIconFor(file.name) }}</span>
                  <span class="upm-file-name">{{ file.name }}</span>
                  <span class="upm-file-size">{{ humanSize(file.size) }}</span>
                  <button class="upm-file-remove" @click.stop="removeFile(idx)" title="移除">✕</button>
                </div>
              </div>
            </div>

            <!-- 下载限制 -->
            <div class="upm-field">
              <label class="upm-label">下载设置</label>
              <div class="upm-hint" style="margin-bottom:8px">设置其他用户下载文件的方式</div>
              <div class="upm-access-modes">
                <div class="upm-access-card" :class="{ on: fileAccessMode === 'free' }" @click="fileAccessMode = 'free'">
                  <div class="upm-access-card-icon">🌐</div>
                  <div class="upm-access-card-body">
                    <div class="upm-access-card-title">免费下载</div>
                    <div class="upm-access-card-desc">所有用户均可直接下载</div>
                  </div>
                  <div class="upm-access-radio" :class="{ checked: fileAccessMode === 'free' }"></div>
                </div>
                <div class="upm-access-card" :class="{ on: fileAccessMode === 'apply' }" @click="fileAccessMode = 'apply'">
                  <div class="upm-access-card-icon">📋</div>
                  <div class="upm-access-card-body">
                    <div class="upm-access-card-title">申请下载</div>
                    <div class="upm-access-card-desc">用户需提交申请，审核通过后才可下载</div>
                  </div>
                  <div class="upm-access-radio" :class="{ checked: fileAccessMode === 'apply' }"></div>
                </div>
                <div class="upm-access-card" :class="{ on: fileAccessMode === 'paid' }" @click="fileAccessMode = 'paid'">
                  <div class="upm-access-card-icon">💰</div>
                  <div class="upm-access-card-body">
                    <div class="upm-access-card-title">付费下载</div>
                    <div class="upm-access-card-desc">用户需支付费用后才可下载</div>
                  </div>
                  <div class="upm-access-radio" :class="{ checked: fileAccessMode === 'paid' }"></div>
                </div>
              </div>
              <div v-if="fileAccessMode === 'paid'" class="upm-price-row">
                <label class="upm-label">下载价格 (¥)</label>
                <div class="upm-price-input-wrap">
                  <span class="upm-price-prefix">¥</span>
                  <input class="upm-input upm-price-input" type="number" v-model.number="filePrice" min="0" step="0.01" placeholder="0.00" />
                </div>
              </div>
            </div>

            <div class="upm-info-box">
              <div class="upm-info-icon">ℹ️</div>
              <div class="upm-info-text">提交后将进入审核队列，审核通过后将在社区公开展示。审核通常在 24 小时内完成。</div>
            </div>
          </div>
        </div>

        <!-- 底部 -->
        <div class="upm-footer">
          <div class="upm-footer-left">
            <button v-if="step !== 'basic'" class="btn btn-g btn-sm" @click="goStep(step === 'advanced' ? 'intro' : 'basic')">← 上一步</button>
          </div>
          <div class="upm-footer-right">
            <button class="btn btn-g btn-sm" @click="close">取消</button>
            <button v-if="step !== 'advanced'" class="btn btn-p btn-sm" @click="goStep(step === 'basic' ? 'intro' : 'advanced')" :disabled="!name.trim()">下一步 →</button>
            <button v-else class="btn btn-p btn-sm" :disabled="!canSubmit || submitting" @click="submit">{{ submitting ? '提交中...' : '🚀 提交审核' }}</button>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
.upm-overlay { position: fixed; inset: 0; background: rgba(0,0,0,.55); backdrop-filter: blur(4px); z-index: 9000; display: flex; align-items: center; justify-content: center; padding: 16px; }
.upm-modal { background: var(--nav-bg, #1a1a2e); border: .5px solid var(--bd, rgba(255,255,255,.1)); border-radius: 16px; width: 100%; max-width: 720px; max-height: 90vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 64px rgba(0,0,0,.5); }

.upm-header { display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 14px; border-bottom: .5px solid var(--bd); flex-shrink: 0; }
.upm-header-left { display: flex; align-items: center; gap: 12px; }
.upm-icon { font-size: 32px; line-height: 1; }
.upm-icon-img-wrap { width: 36px; height: 36px; border-radius: 10px; overflow: hidden; flex-shrink: 0; }
.upm-icon-img { width: 100%; height: 100%; object-fit: cover; }
.upm-title { font-size: 16px; font-weight: 700; color: var(--tx); }
.upm-sub { font-size: 11px; color: var(--tx3); margin-top: 2px; }
.upm-close { width: 28px; height: 28px; border-radius: 8px; border: none; background: var(--s2); color: var(--tx3); cursor: pointer; font-size: 12px; display: flex; align-items: center; justify-content: center; transition: all .15s; }
.upm-close:hover { background: var(--s3); color: var(--tx); }

.upm-steps { display: flex; align-items: center; gap: 4px; padding: 10px 20px; border-bottom: .5px solid var(--bd); flex-shrink: 0; background: var(--s1); }
.upm-step { display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 7px; border: none; background: none; color: var(--tx3); font-size: 12px; font-family: var(--fn); cursor: pointer; transition: all .15s; }
.upm-step.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }
.upm-step:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.upm-step-num { width: 18px; height: 18px; border-radius: 50%; background: var(--s3); display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; flex-shrink: 0; }
.upm-step.on .upm-step-num { background: var(--amber, #f59e0b); color: #000; }
.upm-step-arrow { color: var(--tx3); font-size: 14px; opacity: .4; }

.upm-body { flex: 1; overflow-y: auto; padding: 18px 20px; }
.upm-section { display: flex; flex-direction: column; gap: 14px; }

.upm-field { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.upm-field-row { display: flex; gap: 12px; }
.upm-label { font-size: 12px; font-weight: 600; color: var(--tx2); }
.upm-req { color: #ef4444; }
.upm-input { background: var(--s2); border: .5px solid var(--bd2); border-radius: 8px; padding: 8px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn); outline: none; transition: border-color .15s; width: 100%; box-sizing: border-box; }
.upm-input:focus { border-color: var(--amber, #f59e0b); }
.upm-textarea { background: var(--s2); border: .5px solid var(--bd2); border-radius: 8px; padding: 10px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn); outline: none; resize: vertical; min-height: 80px; transition: border-color .15s; width: 100%; box-sizing: border-box; line-height: 1.6; }
.upm-textarea:focus { border-color: var(--amber, #f59e0b); }
.upm-select { background: var(--s2); border: .5px solid var(--bd2); border-radius: 8px; padding: 8px 12px; font-size: 13px; color: var(--tx); font-family: var(--fn); outline: none; width: 100%; cursor: pointer; }
.upm-select:focus { border-color: var(--amber, #f59e0b); }
.upm-hint { font-size: 10.5px; color: var(--tx3); }

.upm-icon-area { position: relative; display: flex; flex-direction: column; gap: 8px; }
.upm-icon-preview { width: 64px; height: 64px; border-radius: 14px; background: var(--s2); border: 1.5px dashed var(--bd2); display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all .15s; overflow: hidden; }
.upm-icon-preview:hover { border-color: var(--amber, #f59e0b); }
.upm-icon-preview-img { width: 100%; height: 100%; object-fit: cover; }
.upm-icon-preview-emoji { font-size: 32px; }
.upm-icon-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.upm-icon-action-btn { padding: 4px 10px; border-radius: 6px; border: .5px solid var(--bd2); background: var(--s2); font-size: 11.5px; color: var(--tx2); cursor: pointer; font-family: var(--fn); transition: all .12s; white-space: nowrap; }
.upm-icon-action-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }
.upm-icon-action-btn:disabled { opacity: .5; cursor: not-allowed; }
.upm-clear { color: #ef4444; border-color: rgba(239,68,68,.3); }
.upm-clear:hover { color: #ef4444; border-color: #ef4444; }
.upm-icon-picker { position: absolute; top: 80px; left: 0; background: var(--nav-bg); border: .5px solid var(--bd); border-radius: 10px; padding: 10px; display: flex; flex-wrap: wrap; gap: 4px; width: 260px; z-index: 100; box-shadow: 0 8px 24px rgba(0,0,0,.3); }
.upm-icon-opt { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; font-size: 20px; border-radius: 7px; cursor: pointer; transition: background .12s; }
.upm-icon-opt:hover, .upm-icon-opt.on { background: var(--ad, rgba(245,158,11,.15)); }

.upm-intro-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.upm-intro-toolbar-right { display: flex; align-items: center; gap: 8px; }
.upm-mode-switch { display: flex; border: .5px solid var(--bd2); border-radius: 9px; overflow: hidden; }
.upm-mode-btn { display: flex; align-items: center; gap: 6px; padding: 6px 14px; border: none; background: none; font-size: 12px; color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all .15s; font-weight: 500; }
.upm-mode-btn.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }
.upm-mode-btn:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.upm-mode-icon { font-size: 10px; font-weight: 700; background: var(--s3); padding: 1px 4px; border-radius: 3px; font-family: monospace; }
.upm-mode-btn.on .upm-mode-icon { background: rgba(245,158,11,.25); color: var(--amber, #f59e0b); }

.upm-mode-hint { padding: 7px 12px; border-radius: 7px; font-size: 11.5px; line-height: 1.5; }
.upm-mode-hint.markdown { background: rgba(99,179,237,.08); color: var(--tx3); border: .5px solid rgba(99,179,237,.15); }
.upm-mode-hint.latex { background: rgba(154,117,230,.08); color: var(--tx3); border: .5px solid rgba(154,117,230,.2); }
.upm-mode-hint code { background: var(--s3); padding: 1px 4px; border-radius: 3px; font-size: 11px; font-family: monospace; }

.upm-note-btn { display: flex; align-items: center; gap: 5px; padding: 5px 10px; background: var(--s2); border: .5px solid var(--bd2); border-radius: 7px; font-size: 11.5px; color: var(--tx2); cursor: pointer; font-family: var(--fn); transition: all .15s; white-space: nowrap; }
.upm-note-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }

.upm-preview-toggle { display: flex; border: .5px solid var(--bd2); border-radius: 7px; overflow: hidden; }
.upm-preview-toggle button { padding: 5px 12px; border: none; background: none; font-size: 11.5px; color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all .15s; }
.upm-preview-toggle button.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); }

.upm-md-editor-wrap { border: .5px solid var(--bd2); border-radius: 10px; overflow: hidden; }
.upm-md-toolbar { display: flex; align-items: center; gap: 2px; padding: 6px 10px; background: var(--s2); border-bottom: .5px solid var(--bd); }
.upm-md-tool { min-width: 28px; height: 26px; display: flex; align-items: center; justify-content: center; border: none; background: none; border-radius: 5px; font-size: 12px; color: var(--tx2); cursor: pointer; font-family: var(--fn); transition: all .12s; padding: 0 4px; }
.upm-md-tool:hover { background: var(--s3); color: var(--tx); }
.upm-md-tool-sep { flex: 1; }
.upm-md-chars { font-size: 10px; color: var(--tx3); }
.upm-md-textarea { width: 100%; min-height: 280px; background: var(--s1); border: none; padding: 12px 14px; font-size: 13px; color: var(--tx); font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace; outline: none; resize: vertical; line-height: 1.7; box-sizing: border-box; display: block; }
.upm-md-preview { min-height: 280px; border: .5px solid var(--bd2); border-radius: 10px; padding: 16px; background: var(--s1); }
.upm-md-empty { color: var(--tx3); font-size: 13px; text-align: center; padding: 40px 0; }

.upm-note-picker { border: .5px solid var(--bd); border-radius: 12px; overflow: hidden; background: var(--s1); }
.upm-note-picker-header { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: var(--s2); border-bottom: .5px solid var(--bd); font-size: 12px; font-weight: 600; color: var(--tx); }
.upm-close-sm { width: 22px; height: 22px; border-radius: 6px; border: none; background: var(--s3); color: var(--tx3); cursor: pointer; font-size: 10px; display: flex; align-items: center; justify-content: center; }
.upm-note-filter { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: .5px solid var(--bd); flex-wrap: wrap; }
.upm-note-filter-btn { padding: 3px 10px; border-radius: 6px; border: .5px solid var(--bd2); background: none; font-size: 11px; color: var(--tx3); cursor: pointer; font-family: var(--fn); transition: all .12s; white-space: nowrap; }
.upm-note-filter-btn.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); border-color: rgba(245,158,11,.25); }
.upm-note-filter-btn:hover:not(.on) { color: var(--tx2); background: var(--s2); }
.upm-note-search-wrap { flex: 1; min-width: 120px; }
.upm-note-search-input { padding: 5px 10px; font-size: 11.5px; }
.upm-note-list { max-height: 240px; overflow-y: auto; }
.upm-note-loading, .upm-note-empty { text-align: center; padding: 24px; color: var(--tx3); font-size: 12px; }
.upm-note-item { padding: 10px 14px; border-bottom: .5px solid var(--bd); cursor: pointer; transition: background .12s; }
.upm-note-item:last-child { border-bottom: none; }
.upm-note-item:hover { background: var(--s2); }
.upm-note-item-left { display: flex; align-items: center; gap: 7px; margin-bottom: 3px; }
.upm-note-item-title { font-size: 13px; font-weight: 600; color: var(--tx); }
.upm-note-type-badge { font-size: 10px; padding: 1px 6px; border-radius: 4px; flex-shrink: 0; font-weight: 500; }
.upm-note-type-badge.markdown { background: rgba(99,179,237,.12); color: #63b3ed; border: .5px solid rgba(99,179,237,.2); }
.upm-note-type-badge.latex { background: rgba(154,117,230,.12); color: #9a75e6; border: .5px solid rgba(154,117,230,.25); }
.upm-note-item-meta { display: flex; gap: 10px; font-size: 10.5px; color: var(--tx3); margin-bottom: 4px; }
.upm-note-item-preview { font-size: 11.5px; color: var(--tx3); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.upm-dropzone { border: 1.5px dashed var(--bd2); border-radius: 12px; padding: 28px 20px; text-align: center; cursor: pointer; transition: all .2s; background: var(--s1); }
.upm-dropzone:hover, .upm-dropzone.dragging { border-color: var(--amber, #f59e0b); background: rgba(245,158,11,.04); }
.upm-dropzone.uploading { border-color: var(--amber, #f59e0b); opacity: .7; cursor: wait; }
.upm-dropzone-inner { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.upm-dropzone-icon { font-size: 32px; }
.upm-dropzone-text { font-size: 13px; color: var(--tx2); }
.upm-dropzone-link { color: var(--amber, #f59e0b); text-decoration: underline; cursor: pointer; }
.upm-dropzone-hint { font-size: 11px; color: var(--tx3); }
.upm-dropzone-spinner { width: 24px; height: 24px; border: 2px solid var(--bd2); border-top-color: var(--amber, #f59e0b); border-radius: 50%; animation: upm-spin .6s linear infinite; }
@keyframes upm-spin { to { transform: rotate(360deg); } }

.upm-file-list { border: .5px solid var(--bd); border-radius: 10px; overflow: hidden; margin-top: 8px; }
.upm-file-list-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: var(--s2); border-bottom: .5px solid var(--bd); font-size: 11.5px; font-weight: 600; color: var(--tx); }
.upm-file-total-size { font-weight: 400; color: var(--tx3); }
.upm-file-item { display: flex; align-items: center; gap: 8px; padding: 7px 12px; border-bottom: .5px solid var(--bd); transition: background .1s; }
.upm-file-item:last-child { border-bottom: none; }
.upm-file-item:hover { background: var(--s2); }
.upm-file-icon { font-size: 14px; flex-shrink: 0; }
.upm-file-name { font-size: 12.5px; color: var(--tx); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.upm-file-size { font-size: 10.5px; color: var(--tx3); flex-shrink: 0; }
.upm-file-remove { width: 20px; height: 20px; border-radius: 5px; border: none; background: none; color: var(--tx3); cursor: pointer; font-size: 10px; display: flex; align-items: center; justify-content: center; transition: all .12s; flex-shrink: 0; }
.upm-file-remove:hover { background: rgba(239,68,68,.15); color: #ef4444; }

.upm-access-modes { display: flex; flex-direction: column; gap: 8px; }
.upm-access-card { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: .5px solid var(--bd2); border-radius: 10px; cursor: pointer; transition: all .15s; background: var(--s1); }
.upm-access-card:hover { border-color: var(--bd); background: var(--s2); }
.upm-access-card.on { border-color: var(--amber, #f59e0b); background: rgba(245,158,11,.06); }
.upm-access-card-icon { font-size: 22px; flex-shrink: 0; }
.upm-access-card-body { flex: 1; }
.upm-access-card-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 2px; }
.upm-access-card-desc { font-size: 11.5px; color: var(--tx3); line-height: 1.4; }
.upm-access-radio { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--bd2); flex-shrink: 0; transition: all .15s; position: relative; }
.upm-access-radio.checked { border-color: var(--amber, #f59e0b); background: var(--amber, #f59e0b); }
.upm-access-radio.checked::after { content: ''; position: absolute; top: 3px; left: 3px; width: 7px; height: 7px; border-radius: 50%; background: #000; }

.upm-price-row { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.upm-price-input-wrap { display: flex; align-items: center; gap: 0; }
.upm-price-prefix { padding: 8px 10px; background: var(--s3); border: .5px solid var(--bd2); border-right: none; border-radius: 8px 0 0 8px; font-size: 13px; color: var(--tx2); font-weight: 600; }
.upm-price-input { border-radius: 0 8px 8px 0; max-width: 160px; }

.upm-info-box { display: flex; gap: 10px; padding: 12px 14px; background: rgba(245,158,11,.08); border: .5px solid rgba(245,158,11,.2); border-radius: 10px; }
.upm-info-icon { font-size: 16px; flex-shrink: 0; line-height: 1.5; }
.upm-info-text { font-size: 12px; color: var(--tx2); line-height: 1.6; }

.upm-footer { display: flex; align-items: center; justify-content: space-between; padding: 12px 20px; border-top: .5px solid var(--bd); flex-shrink: 0; background: var(--s1); }
.upm-footer-right { display: flex; gap: 8px; }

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
.rendered-intro :deep(th), .rendered-intro :deep(td) { padding: 6px 10px; border: .5px solid var(--bd); text-align: left; }
.rendered-intro :deep(th) { background: var(--s2); font-weight: 600; color: var(--tx); }
.rendered-intro :deep(.katex-display) { overflow-x: auto; padding: 8px 0; }
.rendered-intro :deep(.katex) { font-size: 1em; }

@media (max-width: 640px) {
  .upm-modal { max-height: 95vh; border-radius: 12px; }
  .upm-field-row { flex-direction: column; }
  .upm-steps { gap: 2px; }
  .upm-step { font-size: 11px; padding: 4px 8px; }
  .upm-intro-toolbar { flex-direction: column; align-items: flex-start; }
}
</style>
