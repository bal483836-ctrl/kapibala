<!-- 中文：视频详情视图。集成播放器、弹幕、章节、评论、相关推荐等。 -->
<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UserApi, VideoApi, BookmarkApi, type VideoCommentItem, type DanmakuItem } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
import VideoPlayer from '@/components/video/VideoPlayer.vue'
import type { VideoChapter } from '@/types'
import { useRewardAction } from '@/composables/useRewardAction'
import CoinRewardModal from '@/components/global/CoinRewardModal.vue'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'
import type { Video } from '@/types'
import { useAuthStore } from '@/stores/auth'
import { trackEvent } from '@/lib/track'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const inbox = useInboxStore()
const auth = useAuthStore()
const isPreviewMode = computed(() => route.query.preview === '1')

const video = ref<Video | null>(null)
const loading = ref(true)
const recVideos = ref<any[]>([])
const comments = ref<VideoCommentItem[]>([])
const commentsTotal = ref(0)
const commentsLoading = ref(false)
const commentText = ref('')
const replyTo = ref<VideoCommentItem | null>(null)
const liked = ref(false)
const favorited = ref(false)
const likeBusy = ref(false)
const descExpanded = ref(false)
const descNeedsClamp = ref(false)
const descEl = ref<HTMLElement | null>(null)
const playCounted = ref(false)  // 当前会话是否已上报过 play
const playerRef = ref<InstanceType<typeof VideoPlayer> | null>(null)
const currentTime = ref(0)
const showChapterEditor = ref(false)
const editedChapters = ref<VideoChapter[]>([])
const savingChapters = ref(false)
const generatingChapters = ref(false)
const danmaku = ref<DanmakuItem[]>([])
const { rewarding, rewarded, resetRewardState, submitReward } = useRewardAction()
const showCoinModal = ref(false)
const followSubmitting = ref(false)
const authorFollowed = ref(false)

/* ── 工具 ── */
function fmtDuration(sec: number) {
  if (!sec || sec <= 0) return '00:00'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
function parseDuration(text: string): number {
  // 接受 "ss" / "mm:ss" / "hh:mm:ss"
  const parts = text.trim().split(':').map((x) => parseInt(x, 10))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}
function fmtCount(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n || 0)
}
function fmtDate(iso?: string) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}
function fmtRelTime(iso: string) {
  const t = +new Date(iso)
  const diff = (Date.now() - t) / 1000
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`
  return fmtDate(iso)
}
function authorName(v?: Video | null) {
  if (!v) return '未知'
  return (v.author as any)?.nickname || (v.author as any)?.name || (v.author as any)?.username || '未知'
}
function authorAvatar(v?: Video | null) {
  return (v?.author as any)?.avatar || ''
}
function authorInitial(v?: Video | null) {
  return authorName(v).slice(0, 1).toUpperCase()
}
function authorBg(v?: Video | null) {
  const name = authorName(v)
  return `hsl(${name.charCodeAt(0) * 37 % 360}, 55%, 40%)`
}
function commentAuthorBg(a: VideoCommentItem['author']) {
  if (a.avatarColor) return a.avatarColor
  return `hsl(${(a.nickname || '?').charCodeAt(0) * 37 % 360}, 55%, 40%)`
}

/* ── 加载视频 ── */
async function loadVideo(id: string) {
  loading.value = true
  try {
    const params = isPreviewMode.value ? { preview: '1' } : undefined
    const data = await VideoApi.detail(id, params) as Video
    video.value = data
    liked.value = !!data.liked
    favorited.value = !!data.bookmarked
    descExpanded.value = false
    playCounted.value = false
    resetRewardState()
    authorFollowed.value = false
    window.scrollTo(0, 0)
    if (data.id) {
      trackEvent('resource.viewed', {
        resourceType: 'video',
        resourceId: data.id,
        title: data.title,
      })
    }
    void loadRecs()
    void loadComments()
    void loadDanmaku()
    nextTick(() => {
      if (descEl.value) {
        descNeedsClamp.value = descEl.value.scrollHeight > descEl.value.clientHeight + 2
      }
    })
  } catch (e) {
    ui.toast('视频加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function loadDanmaku() {
  if (!video.value) return
  try {
    const res = await VideoApi.danmaku(video.value.id)
    danmaku.value = res.items
  } catch { danmaku.value = [] }
}
async function sendDanmaku(payload: { content: string; time: number; color: string; type: 'scroll' | 'top' | 'bottom' }) {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const dm = await VideoApi.sendDanmaku(video.value.id, payload)
    danmaku.value = [...danmaku.value, dm]
    // 让当前播放器立即显示
    playerRef.value?.pushDanmaku?.(dm)
  } catch (e: any) {
    ui.toast(e?.message || '发送失败', 'warning')
  }
}

async function loadRecs() {
  if (!video.value) return
  try {
    const res = await VideoApi.related(video.value.id, 8)
    recVideos.value = res.items
  } catch {
    recVideos.value = []
  }
}

async function loadComments() {
  if (!video.value) return
  commentsLoading.value = true
  try {
    const res = await VideoApi.comments(video.value.id, { page: 1, pageSize: 30 })
    comments.value = res.items
    commentsTotal.value = res.total
  } catch {
    comments.value = []
    commentsTotal.value = 0
  } finally {
    commentsLoading.value = false
  }
}

/* 章节工具 */
const sortedChapters = computed<VideoChapter[]>(() => {
  const arr = (video.value?.chapters || []) as VideoChapter[]
  return [...arr].sort((a, b) => a.time - b.time)
})
const activeChapterIndex = computed(() => {
  const arr = sortedChapters.value
  if (!arr.length) return -1
  let idx = 0
  for (let i = 0; i < arr.length; i++) {
    if (currentTime.value >= arr[i].time) idx = i
    else break
  }
  return idx
})
const isAuthor = computed(() => {
  const aid = (video.value?.author as any)?.id
  return auth.isLoggedIn && aid && aid === auth.user?.id
})
function jumpToChapter(c: VideoChapter) {
  playerRef.value?.seekTo(c.time)
}
function openChapterEditor() {
  editedChapters.value = JSON.parse(JSON.stringify(sortedChapters.value))
  showChapterEditor.value = true
}
function addChapterRow() {
  editedChapters.value.push({ time: Math.floor(currentTime.value), title: '新章节' })
}
function removeChapterRow(i: number) {
  editedChapters.value.splice(i, 1)
}
async function saveChapters() {
  if (!video.value) return
  // 校验
  const clean = editedChapters.value
    .map((c) => ({ time: Math.max(0, Math.floor(Number(c.time) || 0)), title: String(c.title || '').trim() }))
    .filter((c) => c.title)
    .sort((a, b) => a.time - b.time)
  if (video.value.duration > 0 && clean.some((c) => c.time >= video.value!.duration)) {
    ui.toast('存在章节时间超过视频总时长', 'warning')
    return
  }
  savingChapters.value = true
  try {
    await VideoApi.update(video.value.id, { chapters: clean })
    video.value.chapters = clean as any
    showChapterEditor.value = false
    ui.toast('章节已保存', 'success')
  } catch (e: any) {
    ui.toast(e?.message || '保存失败', 'warning')
  } finally {
    savingChapters.value = false
  }
}
async function generateAiChapters() {
  if (!video.value || generatingChapters.value) return
  generatingChapters.value = true
  try {
    const res = await VideoApi.aiChapters(video.value.id)
    if (!res.chapters?.length) {
      ui.toast('AI 未返回有效章节，请手工填写', 'warning')
      return
    }
    // 合并：保留已编辑的，追加 AI 草稿后去重（按时间）
    const merged = [...editedChapters.value, ...res.chapters]
    const map = new Map<number, VideoChapter>()
    for (const c of merged) map.set(c.time, c as VideoChapter)
    editedChapters.value = Array.from(map.values()).sort((a, b) => a.time - b.time)
    ui.toast(`AI 已生成 ${res.chapters.length} 个章节草稿，请审阅后保存`, 'success')
  } catch (e: any) {
    ui.toast(e?.message || 'AI 生成失败', 'warning')
  } finally {
    generatingChapters.value = false
  }
}

/* 真实播放计数：<video> 触发 play 后调用一次 */
async function onVideoPlay() {
  if (!video.value || playCounted.value) return
  playCounted.value = true
  try {
    const result = await VideoApi.view(video.value.id)
    if (result.counted && video.value) {
      video.value.views = (video.value.views || 0) + 1
    }
  } catch { /* 静默失败，不打扰播放体验 */ }
}

function goBack() { router.back() }
function goVideoDetail(id: string) { router.push({ name: 'videoDetail', params: { id } }) }
function goAuthor() {
  const id = (video.value?.author as any)?.id
  if (id) router.push({ name: 'author', params: { id } })
}

/* ── 点赞（toggle，后端 Redis 去重） ── */
async function doLike() {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (likeBusy.value) return
  likeBusy.value = true
  const next = !liked.value
  liked.value = next
  video.value.likes = Math.max(0, Number(video.value.likes || 0) + (next ? 1 : -1))
  try {
    const result = await VideoApi.like(video.value.id)
    // 以后端返回为准（防误差）
    if (result.liked !== next) {
      liked.value = result.liked
      video.value.likes = Math.max(0, Number(video.value.likes || 0) + (result.liked ? 1 : -1) - (next ? 1 : -1))
    }
  } catch {
    liked.value = !next
    video.value.likes = Math.max(0, Number(video.value.likes || 0) + (next ? -1 : 1))
    ui.toast('操作失败，请稍后再试', 'warning')
  } finally {
    likeBusy.value = false
  }
}

/* ── 收藏（toggle，不弹收藏夹弹窗：B 站式快速收藏到默认夹） ── */
const showBookmarkModal = ref(false)
async function doFavorite() {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (favorited.value) {
    // 已收藏 → 取消
    try {
      await BookmarkApi.remove('video', video.value.id)
      favorited.value = false
      video.value.bookmarksCount = Math.max(0, (video.value.bookmarksCount || 1) - 1)
      ui.toast('已取消收藏', 'info')
    } catch (e: any) {
      ui.toast(e?.message || '取消收藏失败', 'warning')
    }
  } else {
    // 未收藏 → 弹收藏夹弹窗（让用户选择收藏夹）
    showBookmarkModal.value = true
  }
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  favorited.value = result.bookmarked
  if (video.value && result.bookmarked) {
    video.value.bookmarksCount = (video.value.bookmarksCount || 0) + 1
  }
}

/* ── 投币 ── */
function openRewardVideo() {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  showCoinModal.value = true
}
async function confirmRewardVideo(payload: { points: number; amount: number; message: string }) {
  if (!video.value) return
  const ok = await submitReward({
    targetType: 'video',
    targetId: video.value.id,
    points: payload.points,
    amount: payload.amount,
    message: payload.message,
    actionLabel: '投币',
    successLabel: '投币成功',
    onApplied: () => {
      if (!video.value) return
      video.value.rewardPoints = Number(video.value.rewardPoints || 0) + payload.points
      video.value.rewardAmount = Number(video.value.rewardAmount || 0) + payload.amount
      video.value.rewardsCount = Number(video.value.rewardsCount || 0) + 1
    }
  })
  if (ok) showCoinModal.value = false
}

/* ── 关注作者 ── */
async function toggleFollowAuthor() {
  const authorId = (video.value as any)?.author?.id
  if (!authorId || followSubmitting.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    followSubmitting.value = true
    const result = await UserApi.follow(authorId)
    authorFollowed.value = result.following
    ui.toast(result.following ? `已关注 ${authorName(video.value)}` : `已取消关注 ${authorName(video.value)}`, result.following ? 'success' : 'info')
  } catch (error: any) {
    ui.toast(error?.message || '关注状态更新失败', 'warning')
  } finally {
    followSubmitting.value = false
  }
}

async function openAuthorDm() {
  const author = (video.value as any)?.author
  const peerId = author?.id
  if (!peerId) { ui.toast('当前作者暂未提供私信入口', 'warning'); return }
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    await inbox.openDmThread({
      peerId,
      actorName: authorName(video.value),
      actorAvatar: author?.avatar || null,
      subtitle: author?.username || '',
      actorSubtitle: author?.bio || `${authorName(video.value)} · 创作者`,
      avatarColor: authorBg(video.value)
    })
    ui.openMsgDrawer('dm')
  } catch (error: any) {
    ui.toast(error?.message || '私信入口打开失败', 'warning')
  }
}

async function shareCurrentVideo() {
  const text = window.location.href
  if (!navigator.clipboard) { ui.toast('当前环境不支持自动复制，请手动复制地址栏', 'warning'); return }
  try {
    await navigator.clipboard.writeText(text)
    ui.toast('视频链接已复制到剪贴板', 'success')
  } catch { ui.toast('复制失败，请手动复制地址栏', 'warning') }
}

/* ── 评论 ── */
async function sendComment() {
  if (!video.value) return
  const content = commentText.value.trim()
  if (!content) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    const created = await VideoApi.postComment(video.value.id, {
      content,
      parentId: replyTo.value?.id
    })
    if (replyTo.value) {
      // 回复 → 挂到父评论 replies
      const parent = comments.value.find(c => c.id === replyTo.value!.id)
      if (parent) {
        parent.replies = parent.replies || []
        parent.replies.push(created)
      }
    } else {
      comments.value.unshift(created)
      commentsTotal.value++
      if (video.value) video.value.commentsCount = (video.value.commentsCount || 0) + 1
    }
    commentText.value = ''
    replyTo.value = null
    ui.toast('评论已发布', 'success')
  } catch (e: any) {
    ui.toast(e?.message || '评论失败', 'warning')
  }
}

function startReply(c: VideoCommentItem) {
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  replyTo.value = c
  commentText.value = ''
  nextTick(() => {
    const el = document.querySelector<HTMLInputElement>('.vd-comment-input input')
    el?.focus()
  })
}
function cancelReply() { replyTo.value = null }

async function deleteComment(c: VideoCommentItem) {
  if (!video.value) return
  if (!confirm('确认删除此评论？')) return
  try {
    await VideoApi.deleteComment(video.value.id, c.id)
    if (c.parentId) {
      // 子评论
      for (const p of comments.value) {
        if (p.replies) p.replies = p.replies.filter(r => r.id !== c.id)
      }
    } else {
      comments.value = comments.value.filter(x => x.id !== c.id)
      commentsTotal.value = Math.max(0, commentsTotal.value - 1)
      if (video.value) video.value.commentsCount = Math.max(0, (video.value.commentsCount || 1) - 1)
    }
    ui.toast('已删除', 'info')
  } catch (e: any) {
    ui.toast(e?.message || '删除失败', 'warning')
  }
}

function isMine(c: VideoCommentItem) {
  return auth.isLoggedIn && c.author?.id === auth.user?.id
}

/* ── 专栏 ── */
function goColumn() {
  const colId = video.value?.column?.id
  if (colId) router.push({ name: 'plazaDetail', query: { columnId: colId } }).catch(() => {
    router.push(`/column/${colId}`)
  })
}

onMounted(() => {
  const id = route.params.id as string
  if (id) loadVideo(id)
})

watch(() => route.params.id, (newId) => {
  if (newId && typeof newId === 'string') loadVideo(newId)
})
</script>

<template>
  <div class="vd-page">
    <div v-if="isPreviewMode" class="preview-mode-bar">
      ⚠️ 预览模式 — 此内容尚未发布，仅供内容审核查看，普通用户无法访问
    </div>

    <!-- 顶部条：圆形返回 + 标题 + 关键数据 -->
    <div class="vd-topbar">
      <button class="vd-back-btn" @click="goBack()" title="返回">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      </button>
      <div class="vd-topbar-info" v-if="video">
        <h1 class="vd-topbar-title" :title="video.title">{{ video.title }}</h1>
        <div class="vd-topbar-meta">
          <span>▶ {{ fmtCount(video.views) }} 播放</span>
          <span v-if="video.duration > 0">· {{ fmtDuration(video.duration) }}</span>
          <span>· {{ fmtDate(video.publishedAt) }}</span>
          <span v-if="(video as any).column" class="vd-col-chip" @click.stop="goColumn()">📚 {{ (video as any).column.title }}</span>
        </div>
      </div>
    </div>

    <!-- 加载中 -->
    <div v-if="loading" class="vd-loading">
      <div class="vd-loading-player"></div>
      <div class="vd-loading-info">
        <div style="height:24px;background:var(--s3);border-radius:6px;width:60%;margin-bottom:12px"></div>
        <div style="height:14px;background:var(--s3);border-radius:4px;width:40%"></div>
      </div>
    </div>

    <!-- 内容 -->
    <template v-if="video && !loading">
      <div class="vd-layout">
        <!-- 左侧主区 -->
        <div class="vd-main">
          <!-- 播放器 -->
          <div class="vd-player">
            <VideoPlayer
              v-if="(video as any).playUrl || (video as any).hlsUrl"
              ref="playerRef"
              :play-url="(video as any).playUrl"
              :hls-url="(video as any).hlsUrl"
              :sources="(video as any).sources"
              :chapters="sortedChapters"
              :danmaku="danmaku"
              :duration="video.duration"
              :poster="video.cover"
              :autoplay="true"
              @play="onVideoPlay()"
              @timeupdate="(t: number) => currentTime = t"
              @send-danmaku="sendDanmaku"
            />
            <div v-else class="vd-player-empty">
              <img v-if="video.cover" :src="video.cover" class="vd-player-poster" />
              <div class="vd-player-overlay">
                <span class="vd-player-chip">暂无播放源</span>
              </div>
            </div>
            <div v-if="(video as any).transcodingStatus === 'processing' || (video as any).transcodingStatus === 'pending'" class="vd-tc-hint">
              ⚙️ 正在生成多码率版本，稍后刷新可切换画质
            </div>
          </div>

          <!-- 简介区（取代原来的标题位置） -->
          <div class="vd-section">
            <div class="vd-section-head">
              <strong>视频简介</strong>
              <div class="vd-action-icons">
                <button class="vd-icon-btn" :class="{ on: liked }" @click="doLike()" :disabled="likeBusy" title="点赞">
                  <svg width="18" height="18" viewBox="0 0 24 24" :fill="liked ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                  <span>{{ fmtCount(video.likes) }}</span>
                </button>
                <button class="vd-icon-btn" :class="{ on: favorited }" @click="doFavorite()" title="收藏">
                  <svg width="18" height="18" viewBox="0 0 24 24" :fill="favorited ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <span>{{ fmtCount(video.bookmarksCount || 0) }}</span>
                </button>
                <button class="vd-icon-btn" :class="{ on: rewarded }" @click="openRewardVideo()" :disabled="rewarding" title="投币">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 10h4.5a2 2 0 0 1 0 4H9"/></svg>
                  <span>{{ fmtCount(video.rewardPoints || 0) }}</span>
                </button>
                <button class="vd-icon-btn" @click="shareCurrentVideo()" title="分享">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                </button>
              </div>
            </div>
            <div
              class="vd-desc"
              :class="{ clamped: !descExpanded && descNeedsClamp }"
              ref="descEl"
            >{{ video.description || '作者暂未填写简介' }}</div>
            <button v-if="descNeedsClamp" class="vd-desc-toggle" @click="descExpanded = !descExpanded">
              {{ descExpanded ? '收起' : '展开' }}
            </button>
            <div v-if="video.tags?.length" class="vd-tag-row">
              <span v-for="t in video.tags" :key="t" class="vd-tag">#{{ t }}</span>
            </div>
          </div>

          <!-- 评论区 -->
          <div class="vd-section">
            <div class="vd-section-head">
              <strong>评论 <span class="vd-section-count">{{ commentsTotal }}</span></strong>
            </div>
            <div class="vd-comment-input">
              <input
                class="fi"
                v-model="commentText"
                :placeholder="replyTo ? `回复 @${replyTo.author?.nickname}：` : '发一条友善的评论...'"
                @keydown.enter="sendComment()"
              />
              <button v-if="replyTo" class="btn btn-g btn-sm" @click="cancelReply()">取消</button>
              <button class="btn btn-p btn-sm" :disabled="!commentText.trim()" @click="sendComment()">发送</button>
            </div>
            <div v-if="commentsLoading" class="vd-comment-empty">加载中…</div>
            <div v-else-if="!comments.length" class="vd-comment-empty">暂无评论，来抢沙发吧</div>
            <div v-else class="vd-comment-list">
              <div v-for="c in comments" :key="c.id" class="vd-comment">
                <div class="vd-comment-ava" :style="{ background: commentAuthorBg(c.author) }">
                  <img v-if="c.author.avatar" :src="c.author.avatar" :alt="c.author.nickname" />
                  <span v-else>{{ (c.author.nickname || '?').slice(0, 1).toUpperCase() }}</span>
                </div>
                <div class="vd-comment-body">
                  <div class="vd-comment-meta">
                    <strong>{{ c.author.nickname }}</strong>
                    <span>{{ fmtRelTime(c.createdAt) }}</span>
                  </div>
                  <div class="vd-comment-text">{{ c.content }}</div>
                  <div class="vd-comment-actions">
                    <button @click="startReply(c)">回复</button>
                    <button v-if="isMine(c)" @click="deleteComment(c)">删除</button>
                  </div>
                  <div v-if="c.replies && c.replies.length" class="vd-comment-replies">
                    <div v-for="r in c.replies" :key="r.id" class="vd-comment vd-comment-reply">
                      <div class="vd-comment-ava sm" :style="{ background: commentAuthorBg(r.author) }">
                        <img v-if="r.author.avatar" :src="r.author.avatar" />
                        <span v-else>{{ (r.author.nickname || '?').slice(0, 1).toUpperCase() }}</span>
                      </div>
                      <div class="vd-comment-body">
                        <div class="vd-comment-meta">
                          <strong>{{ r.author.nickname }}</strong>
                          <span>{{ fmtRelTime(r.createdAt) }}</span>
                        </div>
                        <div class="vd-comment-text">{{ r.content }}</div>
                        <div class="vd-comment-actions">
                          <button v-if="isMine(r)" @click="deleteComment(r)">删除</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧：作者卡（窄）→ 所属专栏（若有）→ 相关推荐 -->
        <aside class="vd-side">
          <!-- 作者卡 -->
          <div class="vd-side-card vd-author-side">
            <div class="vd-author-head" @click="goAuthor()">
              <div class="ava a40" :style="{ background: authorBg(video) }">
                <img v-if="authorAvatar(video)" :src="authorAvatar(video)" :alt="authorName(video)" />
                <span v-else>{{ authorInitial(video) }}</span>
              </div>
              <div class="vd-author-info">
                <strong :title="authorName(video)">{{ authorName(video) }}</strong>
                <span>{{ (video.author as any)?.followersCount || 0 }} 粉丝</span>
              </div>
            </div>
            <div class="vd-author-btns">
              <button class="vd-side-btn" @click="openAuthorDm()" title="私信">私信</button>
              <button class="vd-side-btn primary" :class="{ followed: authorFollowed }" :disabled="followSubmitting" @click="toggleFollowAuthor()">
                {{ followSubmitting ? '...' : authorFollowed ? '已关注' : '+ 关注' }}
              </button>
            </div>
          </div>

          <!-- 所属专栏 -->
          <div v-if="(video as any).column" class="vd-side-card vd-col-card" @click="goColumn()">
            <div class="vd-col-cover">
              <img v-if="(video as any).column.cover" :src="(video as any).column.cover" alt="" />
              <span v-else>📚</span>
            </div>
            <div class="vd-col-body">
              <div class="vd-side-title" style="margin-bottom:4px">所属专栏</div>
              <strong>{{ (video as any).column.title }}</strong>
              <span v-if="(video as any).column.pricing === 'paid'">付费 ¥{{ (video as any).column.price }}</span>
              <span v-else>免费</span>
            </div>
          </div>

          <!-- 视频目录 -->
          <div v-if="sortedChapters.length || isAuthor" class="vd-side-card">
            <div class="vd-side-head">
              <div class="vd-side-title" style="margin-bottom:0">视频目录</div>
              <button v-if="isAuthor" class="vd-side-link" @click="openChapterEditor()">{{ sortedChapters.length ? '编辑' : '添加' }}</button>
            </div>
            <div v-if="sortedChapters.length" class="vd-chapter-list">
              <button
                v-for="(c, i) in sortedChapters"
                :key="i"
                class="vd-chapter-item"
                :class="{ on: i === activeChapterIndex }"
                @click="jumpToChapter(c)"
              >
                <span class="vd-chapter-time">{{ fmtDuration(c.time) }}</span>
                <span class="vd-chapter-title">{{ c.title }}</span>
              </button>
            </div>
            <div v-else style="font-size:11px;color:var(--tx3);padding:6px 0">
              暂无章节，点击右上角{{ isAuthor ? '"添加"' : '' }}创建
            </div>
          </div>

          <!-- 相关推荐 -->
          <div class="vd-side-card">
            <div class="vd-side-title">相关推荐</div>
            <div v-for="rec in recVideos" :key="rec.id" class="vd-rec-item" @click="goVideoDetail(rec.id)">
              <div class="vd-rec-thumb">
                <img v-if="rec.cover" :src="rec.cover" alt="" />
                <span v-else style="font-size:24px">🎬</span>
                <span v-if="rec.duration > 0" class="vd-rec-dur">{{ fmtDuration(rec.duration) }}</span>
                <span v-if="rec.fromSameAuthor" class="vd-rec-badge">同作者</span>
              </div>
              <div class="vd-rec-body">
                <div class="vd-rec-title">{{ rec.title }}</div>
                <div class="vd-rec-meta">
                  {{ rec.author?.nickname || '未知' }} · {{ fmtCount(rec.views) }} 播放
                </div>
              </div>
            </div>
            <div v-if="!recVideos.length" style="font-size:11px;color:var(--tx3);padding:8px 0">暂无相关视频</div>
          </div>
        </aside>
      </div>
    </template>

    <!-- 章节编辑器（作者） -->
    <div v-if="showChapterEditor" class="vd-modal-mask" @click.self="showChapterEditor = false">
      <div class="vd-modal">
        <div class="vd-modal-head">
          <strong>编辑视频目录</strong>
          <button class="vd-modal-close" @click="showChapterEditor = false">✕</button>
        </div>
        <div class="vd-modal-body">
          <p class="vd-modal-tip">章节时间支持 mm:ss 或 hh:mm:ss；点"插入当前时间"按钮可填入当前播放位置。</p>
          <div v-for="(c, i) in editedChapters" :key="i" class="vd-chapter-row">
            <input
              class="fi vd-time-input"
              :value="fmtDuration(c.time)"
              @change="(e) => c.time = parseDuration((e.target as HTMLInputElement).value)"
              placeholder="00:00"
            />
            <input class="fi" v-model="c.title" placeholder="章节标题" maxlength="120" />
            <button class="vd-mini-btn" @click="c.time = Math.floor(currentTime)" title="设为当前时间">⏱</button>
            <button class="vd-mini-btn danger" @click="removeChapterRow(i)" title="删除">✕</button>
          </div>
          <div class="vd-modal-actions">
            <button class="btn btn-g btn-sm" @click="addChapterRow()">+ 新增章节</button>
            <button class="btn btn-g btn-sm" :disabled="generatingChapters" @click="generateAiChapters()">
              {{ generatingChapters ? 'AI 生成中…' : '🪄 AI 补全' }}
            </button>
            <div style="flex:1"></div>
            <button class="btn btn-g btn-sm" @click="showChapterEditor = false">取消</button>
            <button class="btn btn-p btn-sm" :disabled="savingChapters" @click="saveChapters()">
              {{ savingChapters ? '保存中…' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <BookmarkModal
      v-if="video"
      :visible="showBookmarkModal"
      @update:visible="showBookmarkModal = $event"
      target-type="video"
      :target-id="video.id || (video as any)._id"
      :target-title="video.title"
      :target-cover="video.cover"
      @done="onBookmarkDone"
    />
    <CoinRewardModal
      :model-value="showCoinModal"
      :loading="rewarding"
      :target-title="video?.title || '视频内容'"
      :target-subtitle="video ? `${authorName(video)} · 视频创作` : '为喜欢的视频投币支持一下'"
      target-icon="🎬"
      target-accent="linear-gradient(135deg, rgba(70, 122, 255, .28), rgba(86, 214, 255, .16))"
      @update:model-value="showCoinModal = $event"
      @confirm="confirmRewardVideo"
    />
  </div>
</template>

<style scoped>
.vd-page { flex: 1; padding: 14px 24px 40px; overflow-y: auto; }

/* ── 顶部条：圆形返回 + 标题 + 数据 ── */
.vd-topbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; min-height: 36px; }
.vd-back-btn {
  flex-shrink: 0;
  width: 36px; height: 36px;
  border-radius: 50%;
  border: .5px solid var(--bd);
  background: var(--s1);
  color: var(--tx2);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer;
  transition: all .15s;
}
.vd-back-btn:hover { background: var(--s2); color: var(--tx); border-color: var(--bd2); }
.vd-topbar-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.vd-topbar-title {
  font-size: 18px; font-weight: 700; color: var(--tx); margin: 0; line-height: 1.3;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.vd-topbar-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--tx3); }
.vd-col-chip {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 2px 8px; border-radius: 999px;
  background: rgba(212,132,74,.12); color: var(--amber);
  font-size: 11px; cursor: pointer; border: .5px solid rgba(212,132,74,.3);
  margin-left: 4px;
}
.vd-col-chip:hover { background: rgba(212,132,74,.2); }

/* ── 骨架 ── */
.vd-loading { max-width: 900px; }
.vd-loading-player {
  aspect-ratio: 16/9; border-radius: 16px;
  background: var(--s2); margin-bottom: 16px;
  animation: pulse 1.5s ease-in-out infinite;
}
.vd-loading-info { padding: 0 4px; }
@keyframes pulse { 0%,100% { opacity: .6 } 50% { opacity: .3 } }

/* ── 布局 ── */
.vd-layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
.vd-main { min-width: 0; }

/* ── 播放器 ── */
.vd-player {
  position: relative; aspect-ratio: 16/9; border-radius: 16px; overflow: hidden;
  background: #000; border: .5px solid rgba(255,255,255,.05);
}
.vd-video-el { width: 100%; height: 100%; object-fit: contain; background: #000; }
.vd-player-empty { position: relative; width: 100%; height: 100%; }
.vd-player-poster { width: 100%; height: 100%; object-fit: cover; }
.vd-player-overlay {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.5);
}
.vd-player-chip {
  padding: 6px 14px; border-radius: 999px;
  background: rgba(0,0,0,.5); color: #fff;
  font-size: 12px; backdrop-filter: blur(8px);
}

/* ── 区块 ── */
.vd-section {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 16px;
  padding: 16px; margin-top: 14px;
}
.vd-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.vd-section-head strong { font-size: 14px; color: var(--tx); font-weight: 600; }
.vd-section-count { font-size: 12px; color: var(--tx3); font-weight: 500; margin-left: 4px; }

/* ── 图标按钮 ── */
.vd-action-icons { display: flex; gap: 6px; align-items: center; }
.vd-icon-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 32px; padding: 0 10px; border-radius: 999px;
  background: transparent; border: .5px solid var(--bd);
  color: var(--tx2); font-size: 12px; cursor: pointer;
  font-family: var(--fn); transition: all .15s;
}
.vd-icon-btn:hover { background: var(--s2); color: var(--tx); border-color: var(--bd2); }
.vd-icon-btn.on { background: rgba(212,132,74,.14); color: var(--al); border-color: rgba(212,132,74,.38); }
.vd-icon-btn:disabled { opacity: .5; cursor: wait; }

/* ── 简介 ── */
.vd-desc {
  font-size: 13px; color: var(--tx2); line-height: 1.85;
  white-space: pre-wrap; word-break: break-word;
}
.vd-desc.clamped {
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden;
}
.vd-desc-toggle {
  margin-top: 6px;
  background: none; border: none; padding: 0;
  color: var(--amber); font-size: 12px; cursor: pointer; font-family: var(--fn);
}
.vd-desc-toggle:hover { text-decoration: underline; }
.vd-tag-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.vd-tag {
  padding: 4px 10px; border-radius: 999px;
  background: rgba(255,255,255,.03); border: .5px solid var(--bd);
  font-size: 11px; color: var(--tx3);
}

/* ── 评论 ── */
.vd-comment-input { display: flex; gap: 10px; margin-bottom: 14px; }
.vd-comment-empty { text-align: center; padding: 24px 0; font-size: 12px; color: var(--tx3); }
.vd-comment-list { display: flex; flex-direction: column; gap: 16px; }
.vd-comment { display: flex; gap: 10px; }
.vd-comment-ava {
  flex-shrink: 0; width: 34px; height: 34px; border-radius: 50%;
  display: inline-flex; align-items: center; justify-content: center;
  color: #fff; font-size: 13px; font-weight: 600; overflow: hidden;
}
.vd-comment-ava.sm { width: 26px; height: 26px; font-size: 11px; }
.vd-comment-ava img { width: 100%; height: 100%; object-fit: cover; }
.vd-comment-body { flex: 1; min-width: 0; }
.vd-comment-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; margin-bottom: 4px; }
.vd-comment-meta strong { color: var(--tx); font-weight: 600; font-size: 13px; }
.vd-comment-meta span { color: var(--tx3); font-size: 11px; }
.vd-comment-text { font-size: 13px; color: var(--tx); line-height: 1.6; word-break: break-word; }
.vd-comment-actions { display: flex; gap: 12px; margin-top: 6px; }
.vd-comment-actions button {
  background: none; border: none; padding: 0;
  color: var(--tx3); font-size: 11px; cursor: pointer; font-family: var(--fn);
}
.vd-comment-actions button:hover { color: var(--amber); }
.vd-comment-replies {
  margin-top: 10px; padding: 10px 12px;
  background: rgba(255,255,255,.02); border-radius: 10px;
  display: flex; flex-direction: column; gap: 10px;
}
.vd-comment-reply { gap: 8px; }

/* ── 右侧 ── */
.vd-side { display: flex; flex-direction: column; gap: 12px; position: sticky; top: 14px; }
.vd-side-card {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 14px; padding: 12px;
}
.vd-side-title { font-size: 12px; font-weight: 600; color: var(--tx2); margin-bottom: 10px; }

/* 作者卡（窄） */
.vd-author-side { padding: 12px; }
.vd-author-head { display: flex; gap: 10px; align-items: center; cursor: pointer; padding: 2px; border-radius: 8px; transition: background .15s; }
.vd-author-head:hover { background: rgba(255,255,255,.02); }
.vd-author-head .ava {
  width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0;
  display: inline-flex; align-items: center; justify-content: center;
  color: #fff; font-weight: 600; overflow: hidden;
}
.vd-author-head .ava img { width: 100%; height: 100%; object-fit: cover; }
.vd-author-info { min-width: 0; flex: 1; }
.vd-author-info strong {
  display: block; font-size: 13px; color: var(--tx); font-weight: 600;
  margin-bottom: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.vd-author-info span { font-size: 11px; color: var(--tx3); }
.vd-author-btns { display: flex; gap: 6px; margin-top: 10px; }
.vd-side-btn {
  flex: 1; height: 30px; padding: 0 10px; border-radius: 8px;
  border: .5px solid var(--bd); background: var(--bg);
  color: var(--tx2); font-size: 12px; cursor: pointer; font-family: var(--fn);
  transition: all .15s;
}
.vd-side-btn:hover { background: var(--s2); color: var(--tx); }
.vd-side-btn.primary { background: var(--amber); color: #fff; border-color: var(--amber); }
.vd-side-btn.primary:hover { opacity: .9; }
.vd-side-btn.primary.followed { background: var(--bg); color: var(--tx2); border-color: var(--bd); }
.vd-side-btn:disabled { opacity: .6; cursor: wait; }

/* 专栏卡 */
.vd-col-card { display: flex; gap: 10px; align-items: center; cursor: pointer; transition: background .15s; }
.vd-col-card:hover { background: rgba(255,255,255,.02); }
.vd-col-cover {
  flex-shrink: 0; width: 60px; height: 60px; border-radius: 8px;
  background: var(--s2); display: inline-flex; align-items: center; justify-content: center;
  font-size: 28px; overflow: hidden;
}
.vd-col-cover img { width: 100%; height: 100%; object-fit: cover; }
.vd-col-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.vd-col-body strong {
  font-size: 13px; color: var(--tx); font-weight: 600;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.vd-col-body span { font-size: 11px; color: var(--tx3); }

/* 相关推荐 */
.vd-rec-item { display: flex; gap: 10px; padding: 6px; border-radius: 10px; cursor: pointer; transition: background .15s; margin-bottom: 4px; }
.vd-rec-item:hover { background: rgba(255,255,255,.03); }
.vd-rec-thumb {
  position: relative; width: 120px; aspect-ratio: 16/9; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  overflow: hidden; flex-shrink: 0; background: var(--s2);
}
.vd-rec-thumb img { width: 100%; height: 100%; object-fit: cover; border-radius: 8px; }
.vd-rec-dur {
  position: absolute; right: 4px; bottom: 4px;
  background: rgba(0,0,0,.82); padding: 1px 5px; border-radius: 3px;
  font-size: 9px; color: #fff;
}
.vd-rec-badge {
  position: absolute; left: 4px; top: 4px;
  background: rgba(212,132,74,.9); padding: 1px 5px; border-radius: 3px;
  font-size: 9px; color: #fff; font-weight: 600;
}
.vd-rec-body { flex: 1; min-width: 0; }
.vd-rec-title {
  font-size: 12px; font-weight: 600; color: var(--tx);
  line-height: 1.4; margin-bottom: 4px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.vd-rec-meta { font-size: 10px; color: var(--tx3); line-height: 1.5; }

@media (max-width: 1100px) {
  .vd-layout { grid-template-columns: 1fr; }
  .vd-side { position: static; }
}
@media (max-width: 760px) {
  .vd-page { padding: 10px 14px 32px; }
  .vd-topbar-title { font-size: 16px; }
  .vd-player { border-radius: 12px; }
}

/* ── 转码提示 / 章节 / 编辑器 ── */
.vd-tc-hint {
  position: absolute; left: 12px; bottom: 12px;
  padding: 4px 10px; border-radius: 999px;
  background: rgba(0,0,0,.62); color: #fff;
  font-size: 11px; backdrop-filter: blur(6px);
  z-index: 4; pointer-events: none;
}
.vd-side-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.vd-side-link {
  background: none; border: none; padding: 0;
  color: var(--amber); font-size: 12px; cursor: pointer; font-family: var(--fn);
}
.vd-side-link:hover { text-decoration: underline; }
.vd-chapter-list { display: flex; flex-direction: column; gap: 2px; max-height: 320px; overflow-y: auto; }
.vd-chapter-item {
  display: flex; gap: 10px; align-items: flex-start;
  padding: 8px 10px; border-radius: 8px;
  background: transparent; border: none;
  color: var(--tx2); font-family: var(--fn); font-size: 12px;
  text-align: left; cursor: pointer; transition: background .12s, color .12s;
}
.vd-chapter-item:hover { background: rgba(255,255,255,.04); color: var(--tx); }
.vd-chapter-item.on { background: rgba(212,132,74,.14); color: var(--al); }
.vd-chapter-time {
  flex-shrink: 0; font-variant-numeric: tabular-nums;
  font-size: 11px; color: var(--tx3); padding-top: 1px; min-width: 42px;
}
.vd-chapter-item.on .vd-chapter-time { color: var(--al); }
.vd-chapter-title {
  flex: 1; line-height: 1.5;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}

/* 章节编辑器 */
.vd-modal-mask {
  position: fixed; inset: 0; z-index: 200;
  background: rgba(0,0,0,.55); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.vd-modal {
  width: min(560px, 100%); max-height: 80vh; display: flex; flex-direction: column;
  background: var(--bg); border: .5px solid var(--bd); border-radius: 14px;
  box-shadow: 0 20px 60px rgba(0,0,0,.4); overflow: hidden;
}
.vd-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: .5px solid var(--bd); }
.vd-modal-head strong { font-size: 14px; color: var(--tx); font-weight: 600; }
.vd-modal-close {
  width: 26px; height: 26px; border-radius: 6px;
  background: transparent; border: none; color: var(--tx2); font-size: 16px; cursor: pointer;
}
.vd-modal-close:hover { background: var(--s2); color: var(--tx); }
.vd-modal-body { padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.vd-modal-tip { font-size: 11px; color: var(--tx3); margin: 0 0 6px; line-height: 1.6; }
.vd-chapter-row { display: flex; gap: 8px; align-items: center; }
.vd-time-input { width: 100px; font-variant-numeric: tabular-nums; }
.vd-mini-btn {
  flex-shrink: 0; width: 30px; height: 30px; border-radius: 6px;
  background: var(--s2); border: .5px solid var(--bd); color: var(--tx2);
  font-size: 13px; cursor: pointer;
}
.vd-mini-btn:hover { background: var(--s3); color: var(--tx); }
.vd-mini-btn.danger:hover { color: #ef4444; }
.vd-modal-actions { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }

.preview-mode-bar {
  position: sticky; top: 0; z-index: 100;
  background: #f59e0b; color: #1c1917;
  text-align: center; padding: 8px 16px;
  font-size: 13px; font-weight: 600;
}
</style>
