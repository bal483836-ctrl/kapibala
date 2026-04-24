<script setup lang="ts">
import { ref, watch, computed, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { NoteApi, PostApi, VideoApi, ServiceApi } from '@/api/endpoints'
import UniversalPublishModal from './UniversalPublishModal.vue'

const ui = useUiStore()
const auth = useAuthStore()
const router = useRouter()

/* ═══════════════════════ 状态 ═══════════════════════ */
const step = ref<'selector' | 'form'>('selector')
const kind = ref<'article' | 'video' | 'column' | 'service'>('article')
const title = ref('')
const tags = ref('')
const content = ref('')
const cover = ref('')
const loading = ref(false)

// 文章
const articleVisibility = ref<'public' | 'followers' | 'paid'>('public')
const articlePrice = ref('')
const articleColumn = ref('')  // 选择的专栏 ID

// 视频
const videoUrl = ref('')
const videoColumn = ref('')  // 选择的专栏 ID
type UploadedFile = { url: string; id: string; size: number; name: string }
const videoFile = ref<UploadedFile | null>(null)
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
const svcType = ref('模型部署')
const svcPrice = ref('')
const svcResponseTime = ref('24小时内')
const svcImages = ref<Array<{ url: string; id: string; name: string }>>([])
const svcImgInputRef = ref<HTMLInputElement | null>(null)
const svcDragOver = ref(false)
const svcImgUploading = ref(false)

// 通用发布弹窗（模型/数据集/Skill/MCP）
type UniversalKind = 'model' | 'dataset' | 'skill' | 'mcp'
const universalKinds: string[] = ['model', 'dataset', 'skill', 'mcp', 'tool']
const showUniversalModal = ref(false)
const universalResourceKind = ref<UniversalKind>('model')

const isUniversalKind = computed(() => {
  return ui.publishOpen && universalKinds.includes(ui.publishKind || '')
})

// 用户专栏列表（帖子/视频选择用）
const userColumns = ref<Array<{ id: string; title: string }>>([])
const columnsLoaded = ref(false)

/* ═══════════════════════ 工具函数 ═══════════════════════ */
async function uploadFile(file: File, slot: 'cover' | 'video' | 'svc-img') {
  uploading.value = slot
  try {
    const res = await NoteApi.uploadAttachmentFile(file)
    return { ...res, name: file.name } as UploadedFile
  } finally {
    uploading.value = null
  }
}

function humanSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function normalizeTags() {
  return tags.value.split(/[,，\s]+/).filter(Boolean)
}

function resolvePostVisibility() {
  if (articleVisibility.value === 'public') return 'public'
  if (articleVisibility.value === 'followers') return 'unlisted'
  return 'private'
}

/* ═══════════════════════ 加载用户专栏 ═══════════════════════ */
async function loadUserColumns() {
  if (columnsLoaded.value) return
  try {
    const res = await PostApi.list({ category: 'column', authorId: auth.user?.id, take: 50 } as any)
    const items = (res as any)?.items || (res as any)?.data || []
    userColumns.value = items.map((p: any) => ({ id: p.id, title: p.title }))
  } catch { userColumns.value = [] }
  columnsLoaded.value = true
}

/* ═══════════════════════ 加载用户帖子/视频（专栏关联） ═══════════════════════ */
async function loadUserContent() {
  if (userPosts.value.length || userVideos.value.length) return
  columnContentLoading.value = true
  try {
    const [postsRes, videosRes] = await Promise.all([
      PostApi.list({ authorId: auth.user?.id, take: 100 } as any),
      VideoApi.list({ authorId: auth.user?.id, take: 100 } as any)
    ])
    const pItems = (postsRes as any)?.items || (postsRes as any)?.data || []
    const vItems = (videosRes as any)?.items || (videosRes as any)?.data || []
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
async function pickVideo(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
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

// 拖拽排序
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
    step.value = 'selector'
    return
  }
  kind.value = k as any
  step.value = 'form'
  // 加载专栏列表（帖子/视频用）
  if (k === 'article' || k === 'video') loadUserColumns()
  // 加载用户内容（专栏用）
  if (k === 'column') loadUserContent()
}

/* ═══════════════════════ 重置 ═══════════════════════ */
function reset() {
  step.value = 'selector'
  title.value = ''; tags.value = ''; content.value = ''; cover.value = ''
  videoUrl.value = ''; articlePrice.value = ''
  articleVisibility.value = 'public'; columnPricing.value = 'free'
  columnPrice.value = ''; columnFrequency.value = '每周至少1篇'
  videoFile.value = null; uploading.value = null
  showUniversalModal.value = false
  articleColumn.value = ''; videoColumn.value = ''
  columnSelectedPosts.value = []; columnSelectedVideos.value = []
  columnSearchQ.value = ''; columnContentTab.value = 'posts'
  svcType.value = '模型部署'; svcPrice.value = ''; svcResponseTime.value = '24小时内'
  svcImages.value = []; svcImgUploading.value = false; svcDragOver.value = false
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
    if (pk === 'column') loadUserContent()
    if (pk === 'service') { /* service form */ }
  } else {
    step.value = 'selector'
  }
})

/* ═══════════════════════ 提交 ═══════════════════════ */
async function submit() {
  if (!title.value.trim()) { ui.toast('请填写标题', 'error'); return }
  loading.value = true
  try {
    const titleText = title.value.trim()
    const description = content.value.trim() || '作者暂未补充更多说明。'
    const tagList = normalizeTags()

    if (kind.value === 'article') {
      const payload: any = {
        type: 'article',
        title: titleText,
        contentMarkdown: description,
        cover: cover.value || undefined,
        tags: tagList,
        visibility: resolvePostVisibility()
      }
      if (articleColumn.value) payload.columnId = articleColumn.value
      const created = await PostApi.create(payload)
      ui.toast('帖子已发布成功', 'success')
      ui.closePublish()
      router.push(`/post/${created.id}`)
      return
    }

    if (kind.value === 'video') {
      if (!videoUrl.value.trim()) { ui.toast('请先填写可访问的视频链接', 'error'); return }
      const payload: any = {
        title: titleText,
        description,
        cover: cover.value || undefined,
        videoUrl: videoUrl.value.trim(),
        tags: tagList
      }
      if (videoColumn.value) payload.columnId = videoColumn.value
      const created = await VideoApi.create(payload)
      ui.toast('视频已发布，已同步进入社区内容流', 'success')
      ui.closePublish()
      router.push(`/video/${created.id}`)
      return
    }

    if (kind.value === 'column') {
      // 创建专栏（以帖子形式）
      const payload: any = {
        type: 'article',
        title: titleText,
        contentMarkdown: description,
        cover: cover.value || undefined,
        tags: tagList.length ? tagList : ['专栏'],
        category: 'column',
        visibility: 'public',
        linkedPosts: columnSelectedPosts.value,
        linkedVideos: columnSelectedVideos.value
      }
      const created = await PostApi.create(payload)
      const linkedCount = columnSelectedPosts.value.length + columnSelectedVideos.value.length
      const msg = linkedCount > 0
        ? `专栏已创建，已关联 ${linkedCount} 个内容，将提交审核`
        : '专栏已创建'
      ui.toast(msg, 'success')
      ui.closePublish()
      router.push(`/post/${created.id}`)
      return
    }

    if (kind.value === 'service') {
      const created = await ServiceApi.create({
        title: titleText,
        description,
        category: svcType.value,
        price: Number(svcPrice.value || 0),
        cover: svcImages.value[0]?.url || cover.value || undefined,
        tags: tagList,
        responseTime: svcResponseTime.value,
        images: svcImages.value.map(i => i.url)
      } as any)
      ui.toast('服务已提交审核，审核通过后将在服务市场展示', 'success')
      ui.closePublish()
      router.push('/profile?panel=create')
      return
    }
  } catch (error: any) {
    ui.toast(error?.response?.data?.message || error?.message || '发布失败，请检查字段', 'error')
  } finally { loading.value = false }
}

async function saveDraft() {
  if (!title.value.trim()) { ui.toast('请先填写标题', 'error'); return }
  if (kind.value !== 'article') {
    ui.toast('该类型暂不支持保存草稿，可直接发布', 'info')
    return
  }
  loading.value = true
  try {
    const created = await PostApi.create({
      type: 'article',
      title: title.value.trim(),
      contentMarkdown: content.value.trim() || '（草稿待续写）',
      cover: cover.value || undefined,
      tags: normalizeTags(),
      visibility: 'private'
    } as any)
    ui.toast('已保存为草稿（仅自己可见）', 'success')
    ui.closePublish()
    router.push(`/post/${created.id}`)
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
      <input class="fi" v-model="title" placeholder="给你的文章起个吸引人的标题" />

      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, RAG, 微调... (逗号分隔)" />

      <span class="fl">正文（Markdown）</span>
      <textarea class="fi ta-lg" v-model="content" placeholder="支持 Markdown 语法，发布后可在帖子详情继续阅读"></textarea>

      <span class="fl">封面</span>
      <div class="cover-row">
        <button class="btn btn-g btn-sm" type="button" :disabled="uploading === 'cover'" @click="coverInputRef?.click()">
          {{ uploading === 'cover' ? '上传中…' : (cover ? '更换封面' : '选择图片') }}
        </button>
        <input ref="coverInputRef" type="file" accept="image/*" hidden @change="pickCover" />
        <input class="fi" style="flex:1; margin:0" v-model="cover" placeholder="或粘贴图片 URL" />
      </div>

      <span class="fl">可见性</span>
      <div class="opt-row">
        <div class="vis-opt" :class="{ on: articleVisibility === 'public' }" @click="articleVisibility = 'public'">🌐 公开</div>
        <div class="vis-opt" :class="{ on: articleVisibility === 'followers' }" @click="articleVisibility = 'followers'">👥 仅粉丝</div>
        <div class="vis-opt" :class="{ on: articleVisibility === 'paid' }" @click="articleVisibility = 'paid'">💰 付费阅读</div>
      </div>
      <template v-if="articleVisibility === 'paid'">
        <span class="fl">定价（¥）</span>
        <input class="fi" type="number" v-model="articlePrice" placeholder="9.9" style="margin-bottom:10px" />
      </template>

      <!-- 加入专栏 -->
      <span class="fl">加入专栏（可选）</span>
      <select class="fi" v-model="articleColumn" style="-webkit-appearance:none">
        <option value="">不加入专栏</option>
        <option v-for="col in userColumns" :key="col.id" :value="col.id">{{ col.title }}</option>
      </select>

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-g btn-sm" :disabled="loading || !title" @click="saveDraft()">{{ loading ? '保存中…' : '存草稿' }}</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '发布中…' : '立即发布' }}</button>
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
          <div style="font-size:10px; color:var(--tx3); margin-top:4px">{{ humanSize(videoFile.size) }} · 点击可更换</div>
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
      <input class="fi" v-model="title" placeholder="吸引人的标题" />

      <span class="fl">简介</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="视频内容简介..."></textarea>

      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, 微调, 教程..." />

      <span class="fl">封面</span>
      <div class="cover-row">
        <button class="btn btn-g btn-sm" type="button" :disabled="uploading === 'cover'" @click="coverInputVideoRef?.click()">
          {{ uploading === 'cover' ? '上传中…' : (cover ? '更换封面' : '选择图片') }}
        </button>
        <input ref="coverInputVideoRef" type="file" accept="image/*" hidden @change="pickCover" />
        <input class="fi" style="flex:1; margin:0" v-model="cover" placeholder="或粘贴封面 URL" />
      </div>

      <!-- 加入专栏 -->
      <span class="fl">加入专栏（可选）</span>
      <select class="fi" v-model="videoColumn" style="-webkit-appearance:none">
        <option value="">不加入专栏</option>
        <option v-for="col in userColumns" :key="col.id" :value="col.id">{{ col.title }}</option>
      </select>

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
      <input class="fi" v-model="title" placeholder="例：LLM 工程实践" />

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
      <div class="opt-row">
        <div class="vis-opt" :class="{ on: columnPricing === 'free' }" @click="columnPricing = 'free'">🌐 免费</div>
        <div class="vis-opt" :class="{ on: columnPricing === 'paid' }" @click="columnPricing = 'paid'">💰 付费订阅</div>
        <div class="vis-opt" :class="{ on: columnPricing === 'mixed' }" @click="columnPricing = 'mixed'">🔓 混合</div>
      </div>
      <template v-if="columnPricing !== 'free'">
        <span class="fl">月订阅价格（¥）</span>
        <input class="fi" type="number" v-model="columnPrice" placeholder="29.9" style="margin-bottom:10px" />
      </template>

      <span class="fl">更新承诺</span>
      <select class="fi" v-model="columnFrequency" style="-webkit-appearance:none">
        <option>每周至少1篇</option><option>每周至少2篇</option><option>不定期更新</option>
      </select>

      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="AI, 教程, 深度学习..." />

      <!-- 关联内容 -->
      <div class="col-content-section">
        <div class="col-content-header">
          <span class="fl" style="margin:0">关联内容（可选）</span>
          <span class="col-content-hint">选择的内容将提交审核后加入专栏</span>
        </div>

        <div class="col-tabs">
          <div class="col-tab" :class="{ on: columnContentTab === 'posts' }" @click="columnContentTab = 'posts'">
            帖子 <span class="col-tab-count" v-if="columnSelectedPosts.length">{{ columnSelectedPosts.length }}</span>
          </div>
          <div class="col-tab" :class="{ on: columnContentTab === 'videos' }" @click="columnContentTab = 'videos'">
            视频 <span class="col-tab-count" v-if="columnSelectedVideos.length">{{ columnSelectedVideos.length }}</span>
          </div>
        </div>

        <input class="fi col-search" v-model="columnSearchQ" placeholder="搜索标题..." />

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
              <div class="col-checkbox" :class="{ on: columnSelectedPosts.includes(p.id) }">✓</div>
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
              <div class="col-checkbox" :class="{ on: columnSelectedVideos.includes(v.id) }">✓</div>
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
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '创建中…' : '创建专栏' }}</button>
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
        <!-- 添加按钮 -->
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
      <div class="svc-img-tip">拖拽可调整顺序 · 支持 PNG / JPG / WebP</div>

      <span class="fl">服务类型</span>
      <select class="fi" v-model="svcType" style="-webkit-appearance:none">
        <option>模型部署</option><option>AI开发</option><option>数据标注</option>
        <option>培训咨询</option><option>代码审查</option><option>设计制作</option>
        <option>内容创作</option><option>其他</option>
      </select>

      <span class="fl">标题 *</span>
      <input class="fi" v-model="title" placeholder="例：LLM微调1v1辅导" />

      <span class="fl">详情 *</span>
      <textarea class="fi ta-lg" v-model="content" placeholder="服务内容、交付物、你的资质..."></textarea>

      <div class="svc-price-row">
        <div class="svc-price-col">
          <span class="fl">定价（¥）</span>
          <input class="fi" type="number" v-model="svcPrice" placeholder="299" />
        </div>
        <div class="svc-price-col">
          <span class="fl">响应时间</span>
          <select class="fi" v-model="svcResponseTime" style="-webkit-appearance:none">
            <option>1小时内</option><option>6小时内</option><option>24小时内</option>
            <option>48小时内</option><option>1周内</option>
          </select>
        </div>
      </div>

      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="微调, 部署, 咨询..." />

      <div class="form-actions">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '提交中…' : '提交审核' }}</button>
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
.opt-row { display: flex; gap: 7px; margin-top: 4px; margin-bottom: 12px; }
.form-actions { display: flex; gap: 7px; margin-top: 16px; justify-content: flex-end; }
.vis-opt { flex: 1; text-align: center; padding: 8px; border-radius: 8px; background: var(--s1); border: .5px solid var(--bd); font-size: 11px; color: var(--tx2); cursor: pointer; transition: all .12s; }
.vis-opt.on { background: var(--ad); border-color: rgba(212,132,74,.5); color: var(--al); }
.upload-zone { border: 2px dashed var(--bd2); border-radius: 9px; padding: 18px; text-align: center; cursor: pointer; margin-top: 4px; margin-bottom: 12px; transition: border-color .15s; }
.upload-zone:hover { border-color: var(--amber); }
.upload-zone.uploading { border-color: var(--amber); opacity: .75; cursor: progress; }

/* ── 专栏关联内容 ── */
.col-content-section { margin-top: 12px; border: .5px solid var(--bd); border-radius: 10px; padding: 12px; background: var(--s1); }
.col-content-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.col-content-hint { font-size: 10px; color: var(--tx3); }
.col-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.col-tab { flex: 1; text-align: center; padding: 6px 0; border-radius: 6px; font-size: 11px; color: var(--tx3); cursor: pointer; transition: all .12s; background: var(--s2); display: flex; align-items: center; justify-content: center; gap: 4px; }
.col-tab.on { background: var(--ad); color: var(--al); }
.col-tab-count { background: var(--amber); color: #fff; font-size: 9px; padding: 1px 5px; border-radius: 8px; font-weight: 600; }
.col-search { margin-bottom: 6px !important; }
.col-list { max-height: 200px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
.col-list-empty { text-align: center; padding: 20px; font-size: 11px; color: var(--tx3); }
.col-item { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 7px; cursor: pointer; transition: all .12s; }
.col-item:hover { background: var(--s2); }
.col-item.selected { background: var(--ad); }
.col-item-check { flex-shrink: 0; }
.col-checkbox { width: 18px; height: 18px; border-radius: 4px; border: 1.5px solid var(--bd2); display: flex; align-items: center; justify-content: center; font-size: 10px; color: transparent; transition: all .12s; }
.col-checkbox.on { background: var(--amber); border-color: var(--amber); color: #fff; }
.col-item-info { flex: 1; min-width: 0; }
.col-item-title { font-size: 12px; color: var(--tx); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.col-item-date { font-size: 10px; color: var(--tx3); margin-top: 1px; }

/* ── 服务多图（闲鱼式） ── */
.svc-img-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 6px;
  margin-bottom: 4px;
  padding: 10px;
  border: 2px dashed var(--bd2);
  border-radius: 10px;
  transition: border-color .15s;
  min-height: 100px;
}
.svc-img-grid.drag-over { border-color: var(--amber); background: var(--ad); }

.svc-img-item {
  position: relative;
  aspect-ratio: 1;
  border-radius: 8px;
  overflow: hidden;
  cursor: grab;
  border: 1px solid var(--bd);
  transition: all .15s;
}
.svc-img-item:hover { border-color: var(--amber); }
.svc-img-item:active { cursor: grabbing; }
.svc-img-item img { width: 100%; height: 100%; object-fit: cover; }
.svc-img-badge {
  position: absolute; top: 4px; left: 4px;
  background: var(--amber); color: #fff;
  font-size: 9px; font-weight: 600;
  padding: 1px 6px; border-radius: 4px;
}
.svc-img-del {
  position: absolute; top: 3px; right: 3px;
  width: 18px; height: 18px; border-radius: 50%;
  background: rgba(0,0,0,.55); color: #fff;
  font-size: 10px; border: none; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  opacity: 0; transition: opacity .12s;
}
.svc-img-item:hover .svc-img-del { opacity: 1; }
.svc-img-drag-hint {
  position: absolute; bottom: 3px; right: 4px;
  font-size: 12px; color: rgba(255,255,255,.6);
  opacity: 0; transition: opacity .12s;
}
.svc-img-item:hover .svc-img-drag-hint { opacity: 1; }

.svc-img-add {
  aspect-ratio: 1;
  border-radius: 8px;
  border: 2px dashed var(--bd2);
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 4px; cursor: pointer;
  transition: all .15s;
  font-size: 11px; color: var(--tx3);
}
.svc-img-add:hover { border-color: var(--amber); color: var(--al); }
.svc-img-add.uploading { border-color: var(--amber); opacity: .7; cursor: progress; }
.svc-add-icon { font-size: 28px; font-weight: 300; line-height: 1; color: var(--tx3); }
.svc-img-add:hover .svc-add-icon { color: var(--al); }

.svc-spinner {
  width: 20px; height: 20px;
  border: 2px solid var(--bd2); border-top-color: var(--amber);
  border-radius: 50%;
  animation: spin .6s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.svc-img-tip { font-size: 10px; color: var(--tx3); margin-bottom: 10px; }

.svc-price-row { display: flex; gap: 10px; }
.svc-price-col { flex: 1; }
</style>
