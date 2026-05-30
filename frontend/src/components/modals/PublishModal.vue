<!-- 中文：发布弹窗。提供文章/视频等内容的发布表单。 -->
<script setup lang="ts">
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { NoteApi, PostApi, VideoApi, ServiceApi, ColumnApi } from '@/api/endpoints'
import UniversalPublishModal from './UniversalPublishModal.vue'
import type { Note } from '@/types'

const ui = useUiStore()
const auth = useAuthStore()
const router = useRouter()

/* ═══════════════════════ 状态 ═══════════════════════ */
const step = ref<'selector' | 'form'>('selector')
const kind = ref<'article' | 'video' | 'column' | 'service'>('article')
const title = ref('')
const tagInput = ref('')
const tagList = ref<string[]>([])
const TAG_LIMIT = 6
const content = ref('')
const cover = ref('')
const loading = ref(false)

// 文章
const articleVisibility = ref<'public' | 'followers' | 'paid'>('public')
const articlePrice = ref('')
const articleColumn = ref('')

// 视频
const videoUrl = ref('')
const videoColumn = ref('')
type UploadedFile = { url: string; id: string; size: number; name: string }
const videoFile = ref<UploadedFile | null>(null)
const videoDuration = ref(0)  // 真实视频时长（秒），从 <video> metadata 读取
const videoChapters = ref<{ time: number; title: string }[]>([])

function fmtChapterTime(sec: number) {
  const s = Math.max(0, Math.floor(sec || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}
function parseChapterTime(text: string): number {
  const parts = (text || '').trim().split(':').map((x) => parseInt(x, 10))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}
const uploading = ref<'cover' | 'video' | 'svc-img' | null>(null)
const coverInputRef = ref<HTMLInputElement | null>(null)
const coverInputVideoRef = ref<HTMLInputElement | null>(null)
const videoInputRef = ref<HTMLInputElement | null>(null)

// 专栏
const columnPricing = ref<'free' | 'paid' | 'mixed'>('free')
const columnFrequency = ref('每周至少1篇')
const columnPrice = ref('')
const columnSelectedPosts = ref<string[]>([])
const columnSelectedVideos = ref<string[]>([])
const columnSearchQ = ref('')
const columnContentTab = ref<'posts' | 'videos'>('posts')
const userPosts = ref<Array<{ id: string; title: string; cover?: string; createdAt?: string }>>([])
const userVideos = ref<Array<{ id: string; title: string; cover?: string; createdAt?: string }>>([])
const columnContentLoading = ref(false)

// 服务（闲鱼式多图）
const svcType = ref('other')
const svcPrice = ref('')
const svcResponseTime = ref('24小时内')
const svcImages = ref<Array<{ url: string; id: string; name: string }>>([])
const svcImgInputRef = ref<HTMLInputElement | null>(null)
const svcDragOver = ref(false)
const svcImgUploading = ref(false)

/* ═══════════════════════ 笔记导入 ═══════════════════════ */
const showNotePicker = ref(false)
const noteList = ref<Note[]>([])
const notesLoading = ref(false)
const noteSearch = ref('')
const noteFilterMode = ref<'all' | 'markdown' | 'latex'>('all')

function getNoteType(note: Note): 'markdown' | 'latex' {
  return (note.tags || []).includes('__type:latex') ? 'latex' : 'markdown'
}

const filteredNotes = computed(() => {
  let list = noteList.value
  if (noteFilterMode.value !== 'all') list = list.filter(n => getNoteType(n) === noteFilterMode.value)
  if (noteSearch.value.trim()) {
    const q = noteSearch.value.toLowerCase()
    list = list.filter(n => n.title.toLowerCase().includes(q) || (n.contentMarkdown || '').toLowerCase().includes(q))
  }
  return list
})

async function openNotePicker() {
  showNotePicker.value = true
  if (noteList.value.length) return
  notesLoading.value = true
  try { const list = await NoteApi.list(); noteList.value = Array.isArray(list) ? list : [] }
  catch { ui.toast('笔记加载失败', 'warning') }
  finally { notesLoading.value = false }
}

function pickNote(note: Note) {
  content.value = note.contentMarkdown || ''
  if (!title.value && note.title) title.value = note.title
  if (!tagList.value.length && note.tags?.length) {
    setTagsFromArray(note.tags.filter(t => !t.startsWith('__type:')))
  }
  showNotePicker.value = false
  ui.toast(`已从笔记「${note.title || '无标题'}」导入内容`, 'success')
}

// 通用发布弹窗（模型/数据集/Skill/MCP）
type UniversalKind = 'model' | 'dataset' | 'skill' | 'mcp'
const universalKinds: string[] = ['model', 'dataset', 'skill', 'mcp', 'tool']
const showUniversalModal = ref(false)
const universalResourceKind = ref<UniversalKind>('model')

const isUniversalKind = computed(() => {
  return ui.publishOpen && universalKinds.includes(ui.publishKind || '')
})

// 用户专栏列表（从 ColumnApi.mine 获取）
const userColumns = ref<Array<{ id: string; title: string }>>([])
const columnsLoaded = ref(false)

/* ═══════════════════════ 自定义下拉选择器状态 ═══════════════════════ */
const openPicker = ref<string | null>(null)

function togglePicker(id: string) {
  openPicker.value = openPicker.value === id ? null : id
}
function closePickers() { openPicker.value = null }

function onDocClick(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (!t.closest('.cpk')) closePickers()
}
onMounted(() => document.addEventListener('click', onDocClick, true))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick, true))

/* ═══════════════════════ 选择器选项配置 ═══════════════════════ */
// 服务类型 → 后端 category 字段，使用英文值
const svcTypeOptions = [
  { value: 'model_deploy', label: '模型部署', icon: '🖥' },
  { value: 'ai_dev', label: 'AI开发', icon: '🤖' },
  { value: 'data_label', label: '数据标注', icon: '🏷' },
  { value: 'training', label: '培训咨询', icon: '🎓' },
  { value: 'code_review', label: '代码审查', icon: '🔍' },
  { value: 'design', label: '设计制作', icon: '🎨' },
  { value: 'content', label: '内容创作', icon: '✍' },
  { value: 'other', label: '其他', icon: '📋' },
]

const svcResponseOptions = [
  { value: '1小时内', icon: '⚡' },
  { value: '6小时内', icon: '🕐' },
  { value: '24小时内', icon: '📅' },
  { value: '48小时内', icon: '📆' },
  { value: '1周内', icon: '🗓' },
]

const columnFreqOptions = [
  { value: '每周至少1篇', icon: '📝' },
  { value: '每周至少2篇', icon: '✏' },
  { value: '不定期更新', icon: '🔄' },
]

/* ═══════════════════════ 专栏选择器 ═══════════════════════ */
const columnPickerSearch = ref('')
const filteredUserColumns = computed(() => {
  const q = columnPickerSearch.value.toLowerCase()
  return q ? userColumns.value.filter(c => c.title.toLowerCase().includes(q)) : userColumns.value
})
function selectedColumnTitle(colId: string) {
  if (!colId) return '不加入专栏'
  return userColumns.value.find(c => c.id === colId)?.title || '未知专栏'
}

/* ═══════════════════════ 工具函数 ═══════════════════════ */
async function uploadFile(file: File, slot: 'cover' | 'video' | 'svc-img') {
  uploading.value = slot
  try {
    const res = await NoteApi.uploadAttachmentFile(file)
    return { ...res, name: file.name } as UploadedFile
  } finally { uploading.value = null }
}

function humanSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function setTagsFromArray(items: string[]) {
  tagList.value = []
  for (const item of items) {
    const v = item.trim()
    if (v && !tagList.value.includes(v) && tagList.value.length < TAG_LIMIT) tagList.value.push(v)
  }
}

function addTag() {
  const v = tagInput.value.trim()
  if (v && !tagList.value.includes(v) && tagList.value.length < TAG_LIMIT) tagList.value.push(v)
  if (v) tagInput.value = ''
}

function removeTag(idx: number) {
  tagList.value.splice(idx, 1)
}

function normalizeTags() {
  addTag()
  return tagList.value.slice(0, TAG_LIMIT)
}

/** 前端可见性 → 后端 visibility 枚举 */
function resolvePostVisibility(): 'public' | 'unlisted' | 'private' {
  if (articleVisibility.value === 'public') return 'public'
  if (articleVisibility.value === 'followers') return 'unlisted'
  return 'private'
}

/* ═══════════════════════ 加载用户专栏（使用 ColumnApi.mine） ═══════════════════════ */
async function loadUserColumns() {
  if (columnsLoaded.value) return
  try {
    const res = await ColumnApi.mine()
    const items = (res as any)?.items || []
    userColumns.value = items.map((c: any) => ({ id: c.id, title: c.title }))
  } catch { userColumns.value = [] }
  columnsLoaded.value = true
}

/* ═══════════════════════ 加载用户帖子/视频（专栏关联） ═══════════════════════ */
async function loadUserContent() {
  if (userPosts.value.length || userVideos.value.length) return
  columnContentLoading.value = true
  try {
    const userId = auth.user?.id
    const [postsRes, videosRes] = await Promise.all([
      PostApi.list({ author: userId, pageSize: 50 } as any),
      VideoApi.list({ author: userId, pageSize: 50 } as any)
    ])
    const pItems = (postsRes as any)?.items || []
    const vItems = (videosRes as any)?.items || []
    userPosts.value = pItems.map((p: any) => ({ id: p.id, title: p.title, cover: p.cover, createdAt: p.createdAt }))
    userVideos.value = vItems.map((v: any) => ({ id: v.id, title: v.title, cover: v.cover, createdAt: v.createdAt }))
  } catch { /* ignore */ }
  columnContentLoading.value = false
}

const filteredColumnPosts = computed(() => {
  const q = columnSearchQ.value.toLowerCase()
  return q ? userPosts.value.filter(p => p.title.toLowerCase().includes(q)) : userPosts.value
})
const filteredColumnVideos = computed(() => {
  const q = columnSearchQ.value.toLowerCase()
  return q ? userVideos.value.filter(v => v.title.toLowerCase().includes(q)) : userVideos.value
})

/* ═══════════════════════ 封面上传 ═══════════════════════ */
async function pickCover(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    const info = await uploadFile(file, 'cover')
    cover.value = info.url
    ui.toast('封面上传成功', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '封面上传失败', 'error')
  } finally { (evt.target as HTMLInputElement).value = '' }
}

/* ═══════════════════════ 视频上传 ═══════════════════════ */
function probeVideoDuration(src: string): Promise<number> {
  return new Promise((resolve) => {
    if (!src) return resolve(0)
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    const cleanup = () => { v.src = ''; v.remove() }
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) ? Math.round(v.duration) : 0
      cleanup()
      resolve(d > 0 ? d : 0)
    }
    v.onerror = () => { cleanup(); resolve(0) }
    setTimeout(() => { cleanup(); resolve(0) }, 15000)  // 最多等 15s
    v.src = src
  })
}

async function pickVideo(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    // 上传前先用本地 ObjectURL 读取真实时长，避免依赖远端 CDN 返回元数据的速度
    const localUrl = URL.createObjectURL(file)
    videoDuration.value = await probeVideoDuration(localUrl)
    URL.revokeObjectURL(localUrl)
    videoFile.value = await uploadFile(file, 'video')
    videoUrl.value = videoFile.value.url
    ui.toast('视频上传成功', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '视频上传失败', 'error')
  } finally { (evt.target as HTMLInputElement).value = '' }
}

/* ═══════════════════════ 服务多图上传（闲鱼式） ═══════════════════════ */
async function pickSvcImages(evt: Event) {
  const files = (evt.target as HTMLInputElement).files
  if (!files?.length) return
  await uploadSvcImages(Array.from(files))
  ;(evt.target as HTMLInputElement).value = ''
}

async function uploadSvcImages(files: File[]) {
  const maxCount = 9
  const remaining = maxCount - svcImages.value.length
  if (remaining <= 0) { ui.toast('最多上传 9 张图片', 'error'); return }
  const batch = files.slice(0, remaining).filter(f => f.type.startsWith('image/'))
  if (!batch.length) return
  svcImgUploading.value = true
  try {
    for (const file of batch) {
      const res = await NoteApi.uploadAttachmentFile(file)
      svcImages.value.push({ url: res.url, id: res.id, name: file.name })
    }
    ui.toast(`已上传 ${batch.length} 张图片`, 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '图片上传失败', 'error')
  } finally { svcImgUploading.value = false }
}

function removeSvcImage(idx: number) { svcImages.value.splice(idx, 1) }
function onSvcDragOver(e: DragEvent) { e.preventDefault(); svcDragOver.value = true }
function onSvcDragLeave() { svcDragOver.value = false }
async function onSvcDrop(e: DragEvent) {
  e.preventDefault(); svcDragOver.value = false
  const files = e.dataTransfer?.files
  if (files?.length) await uploadSvcImages(Array.from(files))
}

const svcDragIdx = ref(-1)
function onImgDragStart(idx: number) { svcDragIdx.value = idx }
function onImgDragOver(e: DragEvent, idx: number) {
  e.preventDefault()
  if (svcDragIdx.value < 0 || svcDragIdx.value === idx) return
  const item = svcImages.value.splice(svcDragIdx.value, 1)[0]
  svcImages.value.splice(idx, 0, item)
  svcDragIdx.value = idx
}
function onImgDragEnd() { svcDragIdx.value = -1 }

/* ═══════════════════════ 类型选择器配置 ═══════════════════════ */
const kindConfig: Record<string, { icon: string; label: string; desc: string }> = {
  article:  { icon: '📝', label: '发布帖子 / 文章', desc: '技术博客、教程、经验分享' },
  video:    { icon: '🎬', label: '发布视频', desc: '技术讲解、项目演示' },
  model:    { icon: '🧠', label: '发布模型', desc: 'AI 模型权重、架构' },
  dataset:  { icon: '📦', label: '发布数据集', desc: '高质量数据集分享' },
  skill:    { icon: '🧩', label: '发布 Skill', desc: '可复用 AI 技能' },
  mcp:      { icon: '🔌', label: '发布 MCP', desc: 'MCP Server 服务' },
  service:  { icon: '💼', label: '发布服务', desc: '咨询、开发、培训' },
  column:   { icon: '📚', label: '创建专栏', desc: '系列内容合集' },
}

function selectKind(k: string) {
  if (universalKinds.includes(k)) {
    universalResourceKind.value = (k === 'tool' ? 'model' : k) as UniversalKind
    showUniversalModal.value = true
    step.value = 'form'
    return
  }
  kind.value = k as any
  step.value = 'form'
  if (k === 'article' || k === 'video') loadUserColumns()
  if (k === 'column') loadUserContent()
}

/* ═══════════════════════ 重置 ═══════════════════════ */
function reset() {
  step.value = 'selector'
  title.value = ''; tagInput.value = ''; tagList.value = []; content.value = ''; cover.value = ''
  videoUrl.value = ''; articlePrice.value = ''
  articleVisibility.value = 'public'; columnPricing.value = 'free'
  columnPrice.value = ''; columnFrequency.value = '每周至少1篇'
  videoFile.value = null; videoDuration.value = 0; videoChapters.value = []; uploading.value = null
  showUniversalModal.value = false
  articleColumn.value = ''; videoColumn.value = ''
  columnSelectedPosts.value = []; columnSelectedVideos.value = []
  columnSearchQ.value = ''; columnContentTab.value = 'posts'
  svcType.value = 'other'; svcPrice.value = ''; svcResponseTime.value = '24小时内'
  svcImages.value = []; svcImgUploading.value = false; svcDragOver.value = false
  openPicker.value = null; columnPickerSearch.value = ''
}

/* ═══════════════════════ watch ═══════════════════════ */
watch(() => ui.publishOpen, (v) => {
  if (!v) { reset(); return }
  const pk = ui.publishKind
  if (pk && universalKinds.includes(pk)) {
    universalResourceKind.value = (pk === 'tool' ? 'model' : pk) as UniversalKind
    showUniversalModal.value = true
    step.value = 'form'
  } else if (pk && pk !== 'article') {
    kind.value = pk as any
    step.value = 'form'
    if (pk === 'video') loadUserColumns()
    if ((pk as string) === 'column') loadUserContent()
  } else {
    step.value = 'selector'
  }
})

/* ═══════════════════════ 提交 ═══════════════════════ */
async function submit() {
  if (!title.value.trim()) { ui.toast('请填写标题', 'error'); return }
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  loading.value = true
  try {
    const titleText = title.value.trim()
    const description = content.value.trim() || ''
    const tagList = normalizeTags()

    /* ── 文章 → POST /posts ── */
    if (kind.value === 'article') {
      if (!description) { ui.toast('请填写正文内容', 'error'); loading.value = false; return }
      const payload: Record<string, unknown> = {
        type: 'article',
        title: titleText,
        contentMarkdown: description,
        cover: cover.value || undefined,
        tags: tagList,
        visibility: resolvePostVisibility(),
      }
      // category 传入 columnId 作为标签（后端 CreatePost 支持 category 字段）
      if (articleColumn.value) payload.category = `column:${articleColumn.value}`
      const created = await PostApi.create(payload as any)
      ui.toast('帖子已发布成功', 'success')
      ui.closePublish(); router.push(`/post/${created.id}`); return
    }

    /* ── 视频 → POST /videos ── */
    if (kind.value === 'video') {
      if (!videoUrl.value.trim()) { ui.toast('请先上传视频或填写视频链接', 'error'); loading.value = false; return }
      // 若用户直接粘贴外链未触发上传，再尝试探测一次（同源/CORS 允许时可读到）
      if (!videoDuration.value) {
        videoDuration.value = await probeVideoDuration(videoUrl.value.trim())
      }
      const payload: Record<string, unknown> = {
        title: titleText,
        description: description || undefined,
        cover: cover.value || undefined,
        playUrl: videoUrl.value.trim(),  // 后端字段名是 playUrl
        duration: videoDuration.value,    // 真实秒数；探测失败则为 0
        tags: tagList,
      }
      if (videoColumn.value) payload.columnId = videoColumn.value
      // 仅提交有标题的章节，并按时间升序
      const cleanChapters = videoChapters.value
        .map((c) => ({ time: Math.max(0, Math.floor(Number(c.time) || 0)), title: String(c.title || '').trim() }))
        .filter((c) => c.title)
        .sort((a, b) => a.time - b.time)
      if (cleanChapters.length) payload.chapters = cleanChapters
      const created = await VideoApi.create(payload as any)
      ui.toast('视频已发布，已同步进入社区内容流', 'success')
      ui.closePublish(); router.push(`/video/${created.id}`); return
    }

    /* ── 专栏 → POST /columns ── */
    if (kind.value === 'column') {
      if (!description) { ui.toast('请填写专栏简介', 'error'); loading.value = false; return }
      const payload = {
        title: titleText,
        description: description,
        cover: cover.value || undefined,
        pricing: columnPricing.value,
        price: columnPricing.value !== 'free' ? Number(columnPrice.value || 0) : 0,
        frequency: columnFrequency.value,
        tags: tagList.length ? tagList : ['专栏'],
      }
      const created = await ColumnApi.create(payload)
      const linkedCount = columnSelectedPosts.value.length + columnSelectedVideos.value.length
      const msg = linkedCount > 0
        ? `专栏已创建，已选择 ${linkedCount} 个内容待关联`
        : '专栏已创建成功'
      ui.toast(msg, 'success')
      ui.closePublish()
      router.push(`/plaza/columns/${created.id}`)
      return
    }

    /* ── 服务 → POST /services ── */
    if (kind.value === 'service') {
      const priceNum = Number(svcPrice.value || 0)
      if (priceNum <= 0) { ui.toast('请填写有效的服务定价（大于 0）', 'error'); loading.value = false; return }
      if (description.length < 10) { ui.toast('服务详情至少需要 10 个字符', 'error'); loading.value = false; return }
      const payload = {
        title: titleText,
        description: description,
        category: svcType.value,
        price: priceNum,
        cover: svcImages.value[0]?.url || cover.value || undefined,
        tags: tagList,
        responseTime: svcResponseTime.value,
      }
      const created = await ServiceApi.create(payload)
      ui.toast('服务已提交审核，审核通过后将在服务市场展示', 'success')
      ui.closePublish(); router.push('/profile?panel=create'); return
    }
  } catch (error: any) {
    const msg = error?.response?.data?.message || error?.message || '发布失败，请检查字段'
    ui.toast(msg, 'error')
  } finally { loading.value = false }
}

async function saveDraft() {
  if (!title.value.trim()) { ui.toast('请先填写标题', 'error'); return }
  if (kind.value !== 'article') { ui.toast('该类型暂不支持保存草稿，可直接发布', 'info'); return }
  loading.value = true
  try {
    const created = await PostApi.create({
      type: 'article',
      title: title.value.trim(),
      contentMarkdown: content.value.trim() || '（草稿待续写）',
      cover: cover.value || undefined,
      tags: normalizeTags(),
      visibility: 'private',
    } as any)
    ui.toast('已保存为草稿（仅自己可见）', 'success')
    ui.closePublish(); router.push(`/post/${created.id}`)
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '草稿保存失败', 'error')
  } finally { loading.value = false }
}

function onUniversalClose() { showUniversalModal.value = false; ui.closePublish() }
function onUniversalCreated(_id: string) { showUniversalModal.value = false; ui.closePublish() }

function toggleColumnPost(id: string) {
  const idx = columnSelectedPosts.value.indexOf(id)
  if (idx >= 0) columnSelectedPosts.value.splice(idx, 1)
  else columnSelectedPosts.value.push(id)
}
function toggleColumnVideo(id: string) {
  const idx = columnSelectedVideos.value.indexOf(id)
  if (idx >= 0) columnSelectedVideos.value.splice(idx, 1)
  else columnSelectedVideos.value.push(id)
}

function svcTypeLabel(val: string) {
  return svcTypeOptions.find(o => o.value === val)?.label || '其他'
}
</script>

<template>
  <!-- 通用发布弹窗（模型/数据集/Skill/MCP） -->
  <UniversalPublishModal
    v-if="showUniversalModal"
    :resource-kind="universalResourceKind"
    @close="onUniversalClose"
    @created="onUniversalCreated"
  />

  <!-- ═══════════════════════ 类型选择器 ═══════════════════════ -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'selector' && !showUniversalModal }" @click.self="ui.closePublish()">
    <div class="mbox mbox-lg">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">🚀 选择发布类型</div>
      <div class="ms">选择你想要发布的内容类型</div>
      <div class="pub-guide">
        <div v-for="(cfg, k) in kindConfig" :key="k" class="pg-card" @click="selectKind(k as any)">
          <div class="pg-icon">{{ cfg.icon }}</div>
          <div class="pg-label">{{ cfg.label }}</div>
          <div class="pg-desc">{{ cfg.desc }}</div>
        </div>
      </div>
    </div>
  </div>

  <!-- ═══════════════════════ 文章 ═══════════════════════ -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'article' && !isUniversalKind && !showUniversalModal }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📝 发布文章</div><div class="ms">填写基本信息后发布</div>

      <span class="fl" style="margin-top:0">文章标题 *</span>
      <input class="fi" v-model="title" placeholder="给你的文章起个吸引人的标题" maxlength="240" />

      <span class="fl">标签 <span class="tag-count-hint">{{ tagList.length }}/{{ TAG_LIMIT }}</span></span>
      <div class="tag-editor">
        <div class="tag-pills-row">
          <span v-for="(tag, idx) in tagList" :key="`${tag}-${idx}`" class="tag-pill-edit">
            {{ tag }}
            <button type="button" class="tag-remove-btn" @click="removeTag(idx)" title="删除标签">×</button>
          </span>
        </div>
        <div v-if="tagList.length < TAG_LIMIT" class="tag-input-row">
          <input
            v-model="tagInput"
            class="tag-input-field"
            placeholder="输入标签后按 Enter 或逗号添加"
            maxlength="20"
            @keydown.enter.prevent="addTag"
            @keydown.comma.prevent="addTag"
            @blur="addTag"
          />
        </div>
        <div v-else class="tag-limit-hint">已达到最多 {{ TAG_LIMIT }} 个标签</div>
      </div>

      <div class="note-import-row">
        <span class="fl" style="margin-bottom:0">正文（Markdown）*</span>
        <button class="note-import-btn" type="button" @click="openNotePicker">
          📒 从笔记导入
        </button>
      </div>
      <textarea class="fi ta-lg" v-model="content" placeholder="支持 Markdown 语法，发布后可在帖子详情继续阅读"></textarea>

      <!-- 笔记选择器 -->
      <div v-if="showNotePicker" class="note-picker">
        <div class="note-picker-header">
          <span>选择笔记导入内容</span>
          <button class="note-picker-close" type="button" @click="showNotePicker = false">✕</button>
        </div>
        <div class="note-picker-filter">
          <button class="note-filter-btn" :class="{ on: noteFilterMode === 'all' }" @click="noteFilterMode = 'all'">全部</button>
          <button class="note-filter-btn" :class="{ on: noteFilterMode === 'markdown' }" @click="noteFilterMode = 'markdown'">📄 Markdown</button>
          <button class="note-filter-btn" :class="{ on: noteFilterMode === 'latex' }" @click="noteFilterMode = 'latex'">📐 LaTeX</button>
          <input v-model="noteSearch" class="note-search-input" placeholder="搜索笔记..." />
        </div>
        <div class="note-picker-list">
          <div v-if="notesLoading" class="note-picker-tip">加载笔记中...</div>
          <div v-else-if="!filteredNotes.length" class="note-picker-tip">{{ noteList.length ? '没有匹配的笔记' : '暂无笔记' }}</div>
          <div v-for="note in filteredNotes" :key="note.id" class="note-picker-item" @click="pickNote(note)">
            <div class="note-picker-item-top">
              <span class="note-type-badge" :class="getNoteType(note)">
                {{ getNoteType(note) === 'latex' ? '📐 LaTeX' : '📄 MD' }}
              </span>
              <span class="note-picker-item-title">{{ note.title || '无标题' }}</span>
              <span class="note-picker-item-meta">{{ note.contentMarkdown?.length || 0 }} 字符 · {{ new Date(note.updatedAt).toLocaleDateString('zh-CN') }}</span>
            </div>
            <div class="note-picker-item-preview">{{ (note.contentMarkdown || '').slice(0, 80) }}...</div>
          </div>
        </div>
      </div>

      <span class="fl">封面</span>
      <div class="cover-row">
        <button class="btn btn-g btn-sm" type="button" :disabled="uploading === 'cover'" @click="coverInputRef?.click()">
          {{ uploading === 'cover' ? '上传中…' : (cover ? '更换封面' : '选择图片') }}
        </button>
        <input ref="coverInputRef" type="file" accept="image/*" hidden @change="pickCover" />
        <input class="fi" style="flex:1; margin:0" v-model="cover" placeholder="或粘贴图片 URL" />
      </div>

      <span class="fl">可见性</span>
      <div class="chip-row">
        <div class="chip" :class="{ on: articleVisibility === 'public' }" @click="articleVisibility = 'public'">
          <span class="chip-icon">🌐</span><span class="chip-text">公开</span>
        </div>
        <div class="chip" :class="{ on: articleVisibility === 'followers' }" @click="articleVisibility = 'followers'">
          <span class="chip-icon">👥</span><span class="chip-text">仅粉丝</span>
        </div>
        <div class="chip" :class="{ on: articleVisibility === 'paid' }" @click="articleVisibility = 'paid'">
          <span class="chip-icon">💰</span><span class="chip-text">付费阅读</span>
        </div>
      </div>
      <template v-if="articleVisibility === 'paid'">
        <span class="fl">定价（¥）</span>
        <input class="fi" type="number" v-model="articlePrice" placeholder="9.9" style="margin-bottom:10px" />
      </template>

      <!-- 加入专栏（自定义弹出选择器） -->
      <span class="fl">加入专栏（可选）</span>
      <div class="cpk" @click.stop>
        <div class="cpk-trigger" @click="togglePicker('art-col')">
          <span class="cpk-icon">📚</span>
          <span class="cpk-val">{{ selectedColumnTitle(articleColumn) }}</span>
          <span class="cpk-arrow" :class="{ flip: openPicker === 'art-col' }">▾</span>
        </div>
        <transition name="cpk-fade">
          <div class="cpk-drop" v-if="openPicker === 'art-col'">
            <input class="cpk-search" v-model="columnPickerSearch" placeholder="搜索专栏..." @click.stop />
            <div class="cpk-list">
              <div class="cpk-opt" :class="{ on: !articleColumn }" @click="articleColumn = ''; closePickers()">
                <span class="cpk-opt-icon">🚫</span><span>不加入专栏</span>
              </div>
              <div v-if="!filteredUserColumns.length && !columnPickerSearch" class="cpk-empty">暂无专栏，请先创建专栏</div>
              <div v-if="!filteredUserColumns.length && columnPickerSearch" class="cpk-empty">未找到匹配的专栏</div>
              <div v-for="col in filteredUserColumns" :key="col.id"
                class="cpk-opt" :class="{ on: articleColumn === col.id }"
                @click="articleColumn = col.id; closePickers()">
                <span class="cpk-opt-icon">📖</span>
                <span class="cpk-opt-text">{{ col.title }}</span>
                <span v-if="articleColumn === col.id" class="cpk-check">✓</span>
              </div>
            </div>
          </div>
        </transition>
      </div>

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-g btn-sm" :disabled="loading || !title" @click="saveDraft()">{{ loading ? '保存中…' : '存草稿' }}</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title || !content" @click="submit()">{{ loading ? '发布中…' : '立即发布' }}</button>
      </div>
    </div>
  </div>

  <!-- ═══════════════════════ 视频 ═══════════════════════ -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'video' && !isUniversalKind && !showUniversalModal }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">🎬 发布视频</div><div class="ms">上传视频文件，或填写公开链接</div>

      <div class="upload-zone" :class="{ uploading: uploading === 'video' }" @click="videoInputRef?.click()">
        <template v-if="videoFile">
          <div style="font-size:24px; margin-bottom:6px">✅</div>
          <div style="font-size:12px; color:var(--tx)">{{ videoFile.name }}</div>
          <div style="font-size:10px; color:var(--tx3); margin-top:4px">
            {{ humanSize(videoFile.size) }}
            <template v-if="videoDuration"> · 时长 {{ Math.floor(videoDuration / 60).toString().padStart(2,'0') }}:{{ (videoDuration % 60).toString().padStart(2,'0') }}</template>
            · 点击可更换
          </div>
        </template>
        <template v-else>
          <div style="font-size:32px; margin-bottom:8px">🎬</div>
          <div style="font-size:12px; color:var(--tx2)">{{ uploading === 'video' ? '上传中…' : '点击选择视频文件' }}</div>
          <div style="font-size:10px; color:var(--tx3); margin-top:4px">.mp4 .mov .webm</div>
        </template>
      </div>
      <input ref="videoInputRef" type="file" accept="video/*" hidden @change="pickVideo" />

      <span class="fl">或填写视频链接</span>
      <input class="fi" v-model="videoUrl" placeholder="https://..." />

      <span class="fl">视频标题 *</span>
      <input class="fi" v-model="title" placeholder="吸引人的标题" maxlength="200" />

      <span class="fl">简介</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="视频内容简介..."></textarea>

      <span class="fl">标签 <span class="tag-count-hint">{{ tagList.length }}/{{ TAG_LIMIT }}</span></span>
      <div class="tag-editor">
        <div class="tag-pills-row">
          <span v-for="(tag, idx) in tagList" :key="`${tag}-${idx}`" class="tag-pill-edit">
            {{ tag }}
            <button type="button" class="tag-remove-btn" @click="removeTag(idx)" title="删除标签">×</button>
          </span>
        </div>
        <div v-if="tagList.length < TAG_LIMIT" class="tag-input-row">
          <input
            v-model="tagInput"
            class="tag-input-field"
            placeholder="输入标签后按 Enter 或逗号添加"
            maxlength="20"
            @keydown.enter.prevent="addTag"
            @keydown.comma.prevent="addTag"
            @blur="addTag"
          />
        </div>
        <div v-else class="tag-limit-hint">已达到最多 {{ TAG_LIMIT }} 个标签</div>
      </div>

      <span class="fl">封面</span>
      <div class="cover-row">
        <button class="btn btn-g btn-sm" type="button" :disabled="uploading === 'cover'" @click="coverInputVideoRef?.click()">
          {{ uploading === 'cover' ? '上传中…' : (cover ? '更换封面' : '选择图片') }}
        </button>
        <input ref="coverInputVideoRef" type="file" accept="image/*" hidden @change="pickCover" />
        <input class="fi" style="flex:1; margin:0" v-model="cover" placeholder="或粘贴封面 URL" />
      </div>

      <!-- 加入专栏（自定义弹出选择器） -->
      <span class="fl">加入专栏（可选）</span>
      <div class="cpk" @click.stop>
        <div class="cpk-trigger" @click="togglePicker('vid-col')">
          <span class="cpk-icon">📚</span>
          <span class="cpk-val">{{ selectedColumnTitle(videoColumn) }}</span>
          <span class="cpk-arrow" :class="{ flip: openPicker === 'vid-col' }">▾</span>
        </div>
        <transition name="cpk-fade">
          <div class="cpk-drop" v-if="openPicker === 'vid-col'">
            <input class="cpk-search" v-model="columnPickerSearch" placeholder="搜索专栏..." @click.stop />
            <div class="cpk-list">
              <div class="cpk-opt" :class="{ on: !videoColumn }" @click="videoColumn = ''; closePickers()">
                <span class="cpk-opt-icon">🚫</span><span>不加入专栏</span>
              </div>
              <div v-if="!filteredUserColumns.length && !columnPickerSearch" class="cpk-empty">暂无专栏，请先创建专栏</div>
              <div v-if="!filteredUserColumns.length && columnPickerSearch" class="cpk-empty">未找到匹配的专栏</div>
              <div v-for="col in filteredUserColumns" :key="col.id"
                class="cpk-opt" :class="{ on: videoColumn === col.id }"
                @click="videoColumn = col.id; closePickers()">
                <span class="cpk-opt-icon">📖</span>
                <span class="cpk-opt-text">{{ col.title }}</span>
                <span v-if="videoColumn === col.id" class="cpk-check">✓</span>
              </div>
            </div>
          </div>
        </transition>
      </div>

      <!-- 视频目录（可选） -->
      <span class="fl">视频目录（可选）</span>
      <div class="vid-ch-list">
        <div v-for="(c, i) in videoChapters" :key="i" class="vid-ch-row">
          <input class="fi vid-ch-time" :value="fmtChapterTime(c.time)"
                 @change="(e) => c.time = parseChapterTime((e.target as HTMLInputElement).value)"
                 placeholder="00:00" />
          <input class="fi" v-model="c.title" placeholder="章节标题" maxlength="120" />
          <button type="button" class="vid-ch-mini" @click="videoChapters.splice(i, 1)" title="删除">✕</button>
        </div>
        <div class="vid-ch-actions">
          <button type="button" class="btn btn-g btn-sm" @click="videoChapters.push({ time: 0, title: '' })">+ 新增章节</button>
          <span style="font-size:10px;color:var(--tx3);align-self:center;">发布后可在详情页用 AI 一键补全</span>
        </div>
      </div>

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title || !videoUrl" @click="submit()">{{ loading ? '发布中…' : '立即发布' }}</button>
      </div>
    </div>
  </div>

  <!-- ═══════════════════════ 专栏 ═══════════════════════ -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'column' && !isUniversalKind && !showUniversalModal }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w mbox-tall">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📚 创建专栏</div><div class="ms">打包系列内容，读者可订阅</div>

      <span class="fl" style="margin-top:0">专栏名称 *</span>
      <input class="fi" v-model="title" placeholder="例：LLM 工程实践" maxlength="200" />

      <span class="fl">简介 *</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="专栏定位、目标读者..."></textarea>

      <span class="fl">封面</span>
      <div class="cover-row">
        <button class="btn btn-g btn-sm" type="button" :disabled="uploading === 'cover'" @click="coverInputRef?.click()">
          {{ uploading === 'cover' ? '上传中…' : (cover ? '更换' : '选择封面') }}
        </button>
        <input ref="coverInputRef" type="file" accept="image/*" hidden @change="pickCover" />
        <input class="fi" style="flex:1; margin:0" v-model="cover" placeholder="或粘贴封面 URL" />
      </div>

      <span class="fl">定价方式</span>
      <div class="chip-row">
        <div class="chip" :class="{ on: columnPricing === 'free' }" @click="columnPricing = 'free'">
          <span class="chip-icon">🌐</span><span class="chip-text">免费</span>
        </div>
        <div class="chip" :class="{ on: columnPricing === 'paid' }" @click="columnPricing = 'paid'">
          <span class="chip-icon">💰</span><span class="chip-text">付费订阅</span>
        </div>
        <div class="chip" :class="{ on: columnPricing === 'mixed' }" @click="columnPricing = 'mixed'">
          <span class="chip-icon">🔓</span><span class="chip-text">混合</span>
        </div>
      </div>
      <template v-if="columnPricing !== 'free'">
        <span class="fl">订阅价格（¥）</span>
        <input class="fi" type="number" v-model="columnPrice" placeholder="29.9" style="margin-bottom:10px" />
      </template>

      <!-- 更新承诺 -->
      <span class="fl">更新承诺</span>
      <div class="chip-row">
        <div v-for="opt in columnFreqOptions" :key="opt.value"
          class="chip" :class="{ on: columnFrequency === opt.value }"
          @click="columnFrequency = opt.value">
          <span class="chip-icon">{{ opt.icon }}</span><span class="chip-text">{{ opt.value }}</span>
        </div>
      </div>

      <span class="fl">标签 <span class="tag-count-hint">{{ tagList.length }}/{{ TAG_LIMIT }}</span></span>
      <div class="tag-editor">
        <div class="tag-pills-row">
          <span v-for="(tag, idx) in tagList" :key="`${tag}-${idx}`" class="tag-pill-edit">
            {{ tag }}
            <button type="button" class="tag-remove-btn" @click="removeTag(idx)" title="删除标签">×</button>
          </span>
        </div>
        <div v-if="tagList.length < TAG_LIMIT" class="tag-input-row">
          <input
            v-model="tagInput"
            class="tag-input-field"
            placeholder="输入标签后按 Enter 或逗号添加"
            maxlength="20"
            @keydown.enter.prevent="addTag"
            @keydown.comma.prevent="addTag"
            @blur="addTag"
          />
        </div>
        <div v-else class="tag-limit-hint">已达到最多 {{ TAG_LIMIT }} 个标签</div>
      </div>

      <!-- 关联内容 -->
      <div class="col-content-section">
        <div class="col-content-header">
          <span class="fl" style="margin:0">关联内容（可选）</span>
          <span class="col-content-hint">选择的内容将提交审核后加入专栏</span>
        </div>

        <div class="col-tabs">
          <div class="col-tab" :class="{ on: columnContentTab === 'posts' }" @click="columnContentTab = 'posts'">
            📝 帖子 <span class="col-tab-count" v-if="columnSelectedPosts.length">{{ columnSelectedPosts.length }}</span>
          </div>
          <div class="col-tab" :class="{ on: columnContentTab === 'videos' }" @click="columnContentTab = 'videos'">
            🎬 视频 <span class="col-tab-count" v-if="columnSelectedVideos.length">{{ columnSelectedVideos.length }}</span>
          </div>
        </div>

        <div class="cpk-search-wrap">
          <input class="cpk-search" v-model="columnSearchQ" placeholder="搜索标题..." />
        </div>

        <div class="col-list" v-if="columnContentLoading">
          <div class="col-list-empty">加载中...</div>
        </div>
        <div class="col-list" v-else-if="columnContentTab === 'posts'">
          <div v-if="!filteredColumnPosts.length" class="col-list-empty">暂无帖子</div>
          <div
            v-for="p in filteredColumnPosts" :key="p.id"
            class="col-item" :class="{ selected: columnSelectedPosts.includes(p.id) }"
            @click="toggleColumnPost(p.id)"
          >
            <div class="col-item-check">
              <div class="col-checkbox" :class="{ on: columnSelectedPosts.includes(p.id) }">
                <svg v-if="columnSelectedPosts.includes(p.id)" width="10" height="10" viewBox="0 0 10 10"><path d="M2 5l2.5 2.5L8 3" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
            </div>
            <div class="col-item-info">
              <div class="col-item-title">{{ p.title }}</div>
              <div class="col-item-date" v-if="p.createdAt">{{ new Date(p.createdAt).toLocaleDateString() }}</div>
            </div>
          </div>
        </div>
        <div class="col-list" v-else>
          <div v-if="!filteredColumnVideos.length" class="col-list-empty">暂无视频</div>
          <div
            v-for="v in filteredColumnVideos" :key="v.id"
            class="col-item" :class="{ selected: columnSelectedVideos.includes(v.id) }"
            @click="toggleColumnVideo(v.id)"
          >
            <div class="col-item-check">
              <div class="col-checkbox" :class="{ on: columnSelectedVideos.includes(v.id) }">
                <svg v-if="columnSelectedVideos.includes(v.id)" width="10" height="10" viewBox="0 0 10 10"><path d="M2 5l2.5 2.5L8 3" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </div>
            </div>
            <div class="col-item-info">
              <div class="col-item-title">{{ v.title }}</div>
              <div class="col-item-date" v-if="v.createdAt">{{ new Date(v.createdAt).toLocaleDateString() }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title || !content" @click="submit()">{{ loading ? '创建中…' : '创建专栏' }}</button>
      </div>
    </div>
  </div>

  <!-- ═══════════════════════ 服务（闲鱼式多图） ═══════════════════════ -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'service' && !isUniversalKind && !showUniversalModal }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w mbox-tall">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">💼 发布服务</div><div class="ms">上传图片展示你的服务，审核通过后上架</div>

      <!-- 闲鱼式图片上传区 -->
      <span class="fl" style="margin-top:0">服务图片（最多 9 张，第一张为封面）</span>
      <div
        class="svc-img-grid"
        :class="{ 'drag-over': svcDragOver }"
        @dragover="onSvcDragOver"
        @dragleave="onSvcDragLeave"
        @drop="onSvcDrop"
      >
        <div
          v-for="(img, idx) in svcImages" :key="img.id"
          class="svc-img-item"
          draggable="true"
          @dragstart="onImgDragStart(idx)"
          @dragover="(e: DragEvent) => onImgDragOver(e, idx)"
          @dragend="onImgDragEnd"
        >
          <img :src="img.url" :alt="img.name" />
          <div class="svc-img-badge" v-if="idx === 0">封面</div>
          <button class="svc-img-del" @click.stop="removeSvcImage(idx)">✕</button>
          <div class="svc-img-drag-hint">⠿</div>
        </div>
        <div
          v-if="svcImages.length < 9"
          class="svc-img-add"
          :class="{ uploading: svcImgUploading }"
          @click="svcImgInputRef?.click()"
        >
          <template v-if="svcImgUploading">
            <div class="svc-spinner"></div>
            <span>上传中</span>
          </template>
          <template v-else>
            <div class="svc-add-icon">+</div>
            <span>{{ svcImages.length === 0 ? '添加图片' : `${svcImages.length}/9` }}</span>
          </template>
        </div>
      </div>
      <input ref="svcImgInputRef" type="file" accept="image/*" multiple hidden @change="pickSvcImages" />
      <div class="svc-img-tip">拖拽可调整顺序 · 支持 PNG / JPG / WebP · 第一张将作为服务封面</div>

      <!-- 服务类型（chip 网格选择器） -->
      <span class="fl">服务类型</span>
      <div class="chip-grid">
        <div v-for="opt in svcTypeOptions" :key="opt.value"
          class="chip" :class="{ on: svcType === opt.value }"
          @click="svcType = opt.value">
          <span class="chip-icon">{{ opt.icon }}</span><span class="chip-text">{{ opt.label }}</span>
        </div>
      </div>

      <span class="fl">标题 *</span>
      <input class="fi" v-model="title" placeholder="例：LLM微调1v1辅导" maxlength="100" />

      <span class="fl">详情 *（至少 10 字）</span>
      <textarea class="fi ta-lg" v-model="content" placeholder="服务内容、交付物、你的资质..."></textarea>

      <div class="svc-price-row">
        <div class="svc-price-col">
          <span class="fl">定价（¥）*</span>
          <input class="fi" type="number" v-model="svcPrice" placeholder="299" min="1" max="99999" />
        </div>
        <div class="svc-price-col">
          <!-- 响应时间（弹出选择器） -->
          <span class="fl">响应时间</span>
          <div class="cpk" @click.stop>
            <div class="cpk-trigger" @click="togglePicker('svc-rt')">
              <span class="cpk-icon">{{ svcResponseOptions.find(o => o.value === svcResponseTime)?.icon || '📅' }}</span>
              <span class="cpk-val">{{ svcResponseTime }}</span>
              <span class="cpk-arrow" :class="{ flip: openPicker === 'svc-rt' }">▾</span>
            </div>
            <transition name="cpk-fade">
              <div class="cpk-drop cpk-drop-up" v-if="openPicker === 'svc-rt'">
                <div class="cpk-list">
                  <div v-for="opt in svcResponseOptions" :key="opt.value"
                    class="cpk-opt" :class="{ on: svcResponseTime === opt.value }"
                    @click="svcResponseTime = opt.value; closePickers()">
                    <span class="cpk-opt-icon">{{ opt.icon }}</span>
                    <span class="cpk-opt-text">{{ opt.value }}</span>
                    <span v-if="svcResponseTime === opt.value" class="cpk-check">✓</span>
                  </div>
                </div>
              </div>
            </transition>
          </div>
        </div>
      </div>

      <span class="fl">标签 <span class="tag-count-hint">{{ tagList.length }}/{{ TAG_LIMIT }}</span></span>
      <div class="tag-editor">
        <div class="tag-pills-row">
          <span v-for="(tag, idx) in tagList" :key="`${tag}-${idx}`" class="tag-pill-edit">
            {{ tag }}
            <button type="button" class="tag-remove-btn" @click="removeTag(idx)" title="删除标签">×</button>
          </span>
        </div>
        <div v-if="tagList.length < TAG_LIMIT" class="tag-input-row">
          <input
            v-model="tagInput"
            class="tag-input-field"
            placeholder="输入标签后按 Enter 或逗号添加"
            maxlength="20"
            @keydown.enter.prevent="addTag"
            @keydown.comma.prevent="addTag"
            @blur="addTag"
          />
        </div>
        <div v-else class="tag-limit-hint">已达到最多 {{ TAG_LIMIT }} 个标签</div>
      </div>

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title || !svcPrice || !content" @click="submit()">{{ loading ? '提交中…' : '提交审核' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 类型选择器 ── */
.pub-guide { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; margin-top: 6px; }
.pg-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; padding: 14px 12px; cursor: pointer; transition: all .15s; text-align: center; }
.pg-card:hover { border-color: rgba(212,132,74,.5); background: var(--ad); transform: translateY(-1px); }
.pg-icon { font-size: 28px; margin-bottom: 8px; }
.pg-label { font-size: 12px; font-weight: 500; color: var(--tx); margin-bottom: 3px; white-space: nowrap; }
.pg-desc { font-size: 10px; color: var(--tx3); line-height: 1.3; }
.mbox-lg { max-width: 620px; }
.mbox-tall { max-height: 85vh; overflow-y: auto; }

/* ── 通用表单 ── */
.ta-lg { height: 120px; }
.cover-row { display: flex; gap: 8px; align-items: center; margin-top: 4px; margin-bottom: 10px; }
.form-actions { display: flex; gap: 7px; margin-top: 16px; justify-content: flex-end; }
.vid-ch-list { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
.vid-ch-row { display: flex; gap: 6px; align-items: center; }
.vid-ch-time { width: 92px !important; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.vid-ch-mini {
  flex-shrink: 0; width: 28px; height: 28px; border-radius: 6px;
  background: var(--s2); border: .5px solid var(--bd); color: var(--tx2);
  font-size: 12px; cursor: pointer;
}
.vid-ch-mini:hover { color: #ef4444; }
.vid-ch-actions { display: flex; gap: 8px; align-items: center; margin-top: 4px; }
.upload-zone { border: 2px dashed var(--bd2); border-radius: 9px; padding: 18px; text-align: center; cursor: pointer; margin-top: 4px; margin-bottom: 12px; transition: border-color .15s; }
.upload-zone:hover { border-color: var(--amber); }
.upload-zone.uploading { border-color: var(--amber); opacity: .75; cursor: progress; }

/* 标签编辑器 */
.tag-count-hint {
  font-size: 10px;
  color: var(--tx3);
  font-weight: 400;
  margin-left: 4px;
}
.tag-editor {
  width: 100%;
  margin-bottom: 10px;
}
.tag-pills-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
  min-height: 0;
}
.tag-pills-row:empty {
  margin-bottom: 0;
}
.tag-pill-edit {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px 3px 10px;
  border-radius: 999px;
  background: rgba(212, 132, 74, 0.12);
  color: var(--amber);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}
.tag-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border: none;
  background: rgba(212, 132, 74, 0.25);
  color: var(--amber);
  border-radius: 50%;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  transition: background 0.15s;
}
.tag-remove-btn:hover {
  background: rgba(212, 132, 74, 0.45);
}
.tag-input-row {
  width: 100%;
}
.tag-input-field {
  width: 100%;
  padding: 6px 10px;
  border: 0.5px solid var(--bd);
  border-radius: 7px;
  background: var(--s2);
  color: var(--tx);
  font-size: 12px;
  outline: none;
  transition: border-color 0.15s;
  box-sizing: border-box;
}
.tag-input-field:focus {
  border-color: var(--amber);
}
.tag-limit-hint {
  font-size: 11px;
  color: var(--tx3);
  padding: 4px 2px;
}

/* ═══════════════════════ Chip 选择器 ═══════════════════════ */
.chip-row { display: flex; gap: 7px; margin-top: 4px; margin-bottom: 12px; flex-wrap: wrap; }
.chip-grid { display: flex; gap: 6px; margin-top: 4px; margin-bottom: 12px; flex-wrap: wrap; }
.chip {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 7px 14px; border-radius: 20px;
  background: var(--s1); border: 1px solid var(--bd);
  font-size: 11.5px; color: var(--tx2);
  cursor: pointer; transition: all .15s;
  user-select: none; white-space: nowrap;
}
.chip:hover { border-color: rgba(212,132,74,.35); background: var(--s2); color: var(--tx); }
.chip.on {
  background: var(--ad); border-color: rgba(212,132,74,.6);
  color: var(--al); font-weight: 500;
  box-shadow: 0 0 0 1px rgba(212,132,74,.15);
}
.chip-icon { font-size: 13px; flex-shrink: 0; }
.chip-text { line-height: 1; }

/* ═══════════════════════ 自定义弹出选择器 (cpk) ═══════════════════════ */
.cpk { position: relative; margin-top: 4px; margin-bottom: 12px; }
.cpk-trigger {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 12px; border-radius: 10px;
  background: var(--s1); border: 1px solid var(--bd);
  cursor: pointer; transition: all .15s;
  font-size: 12px; color: var(--tx);
}
.cpk-trigger:hover { border-color: rgba(212,132,74,.4); background: var(--s2); }
.cpk-icon { font-size: 14px; flex-shrink: 0; }
.cpk-val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cpk-arrow {
  font-size: 10px; color: var(--tx3); transition: transform .2s;
  flex-shrink: 0;
}
.cpk-arrow.flip { transform: rotate(180deg); }

.cpk-drop {
  position: absolute; top: calc(100% + 4px); left: 0; right: 0;
  background: var(--s1); border: 1px solid var(--bd2);
  border-radius: 12px; padding: 6px;
  z-index: 500; box-shadow: 0 8px 24px rgba(0,0,0,.25);
  max-height: 260px; display: flex; flex-direction: column;
}
.cpk-drop-up { top: auto; bottom: calc(100% + 4px); }

.cpk-search-wrap { margin-bottom: 6px; }
.cpk-search {
  width: 100%; padding: 7px 10px; border-radius: 8px;
  background: var(--s2); border: 1px solid var(--bd);
  font-size: 11px; color: var(--tx); outline: none;
  font-family: var(--fn); transition: border-color .15s;
  box-sizing: border-box;
}
.cpk-search:focus { border-color: rgba(212,132,74,.5); }
.cpk-search::placeholder { color: var(--tx3); }

.cpk-list {
  overflow-y: auto; flex: 1;
  scrollbar-width: thin;
  scrollbar-color: var(--bd2) transparent;
}
.cpk-opt {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: 8px;
  font-size: 12px; color: var(--tx2);
  cursor: pointer; transition: all .12s;
}
.cpk-opt:hover { background: var(--s2); color: var(--tx); }
.cpk-opt.on { background: var(--ad); color: var(--al); font-weight: 500; }
.cpk-opt-icon { font-size: 14px; flex-shrink: 0; }
.cpk-opt-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cpk-check { font-size: 11px; color: var(--amber); font-weight: 600; flex-shrink: 0; }
.cpk-empty { padding: 16px; text-align: center; font-size: 11px; color: var(--tx3); }

/* cpk 过渡动画 */
.cpk-fade-enter-active { animation: cpkIn .15s ease; }
.cpk-fade-leave-active { animation: cpkIn .1s ease reverse; }
@keyframes cpkIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }

/* ── 专栏关联内容 ── */
.col-content-section { margin-top: 12px; border: 1px solid var(--bd); border-radius: 12px; padding: 12px; background: var(--s1); }
.col-content-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.col-content-hint { font-size: 10px; color: var(--tx3); }
.col-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.col-tab {
  flex: 1; text-align: center; padding: 7px 0; border-radius: 8px;
  font-size: 11.5px; color: var(--tx3); cursor: pointer;
  transition: all .12s; background: var(--s2);
  display: flex; align-items: center; justify-content: center; gap: 5px;
}
.col-tab.on { background: var(--ad); color: var(--al); font-weight: 500; }
.col-tab-count {
  background: var(--amber); color: #fff;
  font-size: 9px; padding: 1px 6px; border-radius: 10px; font-weight: 600;
}
.col-list { max-height: 200px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
.col-list-empty { text-align: center; padding: 20px; font-size: 11px; color: var(--tx3); }
.col-item {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 8px;
  cursor: pointer; transition: all .12s;
}
.col-item:hover { background: var(--s2); }
.col-item.selected { background: var(--ad); }
.col-item-check { flex-shrink: 0; }
.col-checkbox {
  width: 20px; height: 20px; border-radius: 6px;
  border: 1.5px solid var(--bd2);
  display: flex; align-items: center; justify-content: center;
  transition: all .12s;
}
.col-checkbox.on { background: var(--amber); border-color: var(--amber); }
.col-item-info { flex: 1; min-width: 0; }
.col-item-title { font-size: 12px; color: var(--tx); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.col-item-date { font-size: 10px; color: var(--tx3); margin-top: 2px; }

/* ── 服务多图（闲鱼式） ── */
.svc-img-grid {
  display: grid; grid-template-columns: repeat(3, 1fr);
  gap: 8px; margin-top: 6px; margin-bottom: 4px;
  padding: 10px; border: 2px dashed var(--bd2);
  border-radius: 12px; transition: border-color .15s; min-height: 100px;
}
.svc-img-grid.drag-over { border-color: var(--amber); background: var(--ad); }
.svc-img-item {
  position: relative; aspect-ratio: 1; border-radius: 10px;
  overflow: hidden; cursor: grab; border: 1px solid var(--bd); transition: all .15s;
}
.svc-img-item:hover { border-color: var(--amber); }
.svc-img-item:active { cursor: grabbing; }
.svc-img-item img { width: 100%; height: 100%; object-fit: cover; }
.svc-img-badge {
  position: absolute; top: 5px; left: 5px;
  background: var(--amber); color: #fff;
  font-size: 9px; font-weight: 600;
  padding: 2px 7px; border-radius: 6px;
}
.svc-img-del {
  position: absolute; top: 4px; right: 4px;
  width: 20px; height: 20px; border-radius: 50%;
  background: rgba(0,0,0,.55); color: #fff;
  font-size: 10px; border: none; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  opacity: 0; transition: opacity .12s;
}
.svc-img-item:hover .svc-img-del { opacity: 1; }
.svc-img-drag-hint {
  position: absolute; bottom: 4px; right: 5px;
  font-size: 12px; color: rgba(255,255,255,.6);
  opacity: 0; transition: opacity .12s;
}
.svc-img-item:hover .svc-img-drag-hint { opacity: 1; }
.svc-img-add {
  aspect-ratio: 1; border-radius: 10px;
  border: 2px dashed var(--bd2);
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 4px; cursor: pointer; transition: all .15s;
  font-size: 11px; color: var(--tx3);
}
.svc-img-add:hover { border-color: var(--amber); color: var(--al); }
.svc-img-add.uploading { border-color: var(--amber); opacity: .7; cursor: progress; }
.svc-add-icon { font-size: 28px; font-weight: 300; line-height: 1; color: var(--tx3); }
.svc-img-add:hover .svc-add-icon { color: var(--al); }
.svc-spinner {
  width: 20px; height: 20px;
  border: 2px solid var(--bd2); border-top-color: var(--amber);
  border-radius: 50%; animation: spin .6s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.svc-img-tip { font-size: 10px; color: var(--tx3); margin-bottom: 10px; }
.svc-price-row { display: flex; gap: 10px; }
.svc-price-col { flex: 1; }

/* ═══════════════════════ 笔记导入 ═══════════════════════ */
.note-import-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  margin-bottom: 6px;
}
.note-import-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 7px;
  font-size: 11.5px;
  color: var(--tx2);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .15s;
  white-space: nowrap;
}
.note-import-btn:hover { border-color: var(--amber, #f59e0b); color: var(--amber, #f59e0b); }

.note-picker {
  border: 0.5px solid var(--bd);
  border-radius: 12px;
  overflow: hidden;
  background: var(--s1);
  margin-bottom: 12px;
}
.note-picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: var(--s2);
  border-bottom: 0.5px solid var(--bd);
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
}
.note-picker-close {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 13px;
  color: var(--tx3);
  padding: 2px 6px;
  border-radius: 5px;
  transition: all .12s;
  font-family: var(--fn);
}
.note-picker-close:hover { background: var(--s2); color: var(--tx); }

.note-picker-filter {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 0.5px solid var(--bd);
  flex-wrap: wrap;
}
.note-filter-btn {
  padding: 3px 10px;
  border-radius: 6px;
  border: 0.5px solid var(--bd2);
  background: none;
  font-size: 11px;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all .12s;
  white-space: nowrap;
}
.note-filter-btn.on { background: var(--ad, rgba(245,158,11,.15)); color: var(--amber, #f59e0b); border-color: rgba(245,158,11,.25); }
.note-filter-btn:hover:not(.on) { color: var(--tx2); background: var(--s2); }

.note-search-input {
  flex: 1;
  min-width: 120px;
  padding: 5px 10px;
  border-radius: 7px;
  background: var(--s2);
  border: 0.5px solid var(--bd);
  font-size: 11.5px;
  color: var(--tx);
  outline: none;
  font-family: var(--fn);
  transition: border-color .15s;
}
.note-search-input:focus { border-color: rgba(245,158,11,.5); }
.note-search-input::placeholder { color: var(--tx3); }

.note-picker-list { max-height: 240px; overflow-y: auto; }
.note-picker-tip { text-align: center; padding: 24px; color: var(--tx3); font-size: 12px; }

.note-picker-item {
  padding: 10px 14px;
  border-bottom: 0.5px solid var(--bd);
  cursor: pointer;
  transition: background .12s;
}
.note-picker-item:last-child { border-bottom: none; }
.note-picker-item:hover { background: var(--s2); }

.note-picker-item-top {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 4px;
  flex-wrap: wrap;
}
.note-type-badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  flex-shrink: 0;
  font-weight: 500;
}
.note-type-badge.markdown { background: rgba(99,179,237,.12); color: #63b3ed; border: 0.5px solid rgba(99,179,237,.2); }
.note-type-badge.latex { background: rgba(154,117,230,.12); color: #9a75e6; border: 0.5px solid rgba(154,117,230,.25); }
.note-picker-item-title { font-size: 13px; font-weight: 600; color: var(--tx); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.note-picker-item-meta { font-size: 10.5px; color: var(--tx3); white-space: nowrap; flex-shrink: 0; }
.note-picker-item-preview { font-size: 11.5px; color: var(--tx3); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
