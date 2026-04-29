<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UserApi, VideoApi } from '@/api/endpoints'
import BookmarkModal from '@/components/global/BookmarkModal.vue'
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
const recVideos = ref<Video[]>([])
const commentText = ref('')
const liked = ref(false)
const favorited = ref(false)
const { rewarding, rewarded, resetRewardState, submitReward } = useRewardAction()
const showCoinModal = ref(false)
const followSubmitting = ref(false)
const authorFollowed = ref(false)

/* ── 工具函数 ── */
function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
function fmtCount(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}
function authorName(v: Video) {
  return (v.author as any)?.nickname || (v.author as any)?.name || (v.author as any)?.username || '未知'
}
function authorInitial(v: Video) {
  return authorName(v).slice(0, 1).toUpperCase()
}
function authorBg(v: Video) {
  const name = authorName(v)
  return `hsl(${name.charCodeAt(0) * 37 % 360}, 55%, 40%)`
}

/* ── 加载视频 ── */
async function loadVideo(id: string) {
  loading.value = true
  try {
    const params = isPreviewMode.value ? { preview: '1' } : undefined
    video.value = await VideoApi.detail(id, params) as any
    liked.value = false
    favorited.value = false
    resetRewardState()
    authorFollowed.value = false
    window.scrollTo(0, 0)
    // 浏览埋点 → 个人中心历史记录
    if (video.value?.id) {
      trackEvent('resource.viewed', {
        resourceType: 'video',
        resourceId: video.value.id,
        title: video.value.title,
      })
    }
    loadRecs()
  } catch (e) {
    ui.toast('视频加载失败', 'error')
  } finally {
    loading.value = false
  }
}

async function loadRecs() {
  try {
    const res = await VideoApi.list({ page: 1, pageSize: 6 })
    recVideos.value = res.items.filter(v => v.id !== video.value?.id).slice(0, 4)
  } catch { /* ignore */ }
}

function goBack() {
  router.back()
}

function goVideoDetail(id: string) {
  router.push({ name: 'videoDetail', params: { id } })
}

async function doLike() {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  liked.value = !liked.value
  video.value.likes = Math.max(0, Number(video.value.likes || 0) + (liked.value ? 1 : -1))
  ui.toast(liked.value ? '已点赞' : '取消点赞', 'success')
  try {
    await VideoApi.like(video.value.id)
  } catch {
    liked.value = !liked.value
    video.value.likes = Math.max(0, Number(video.value.likes || 0) + (liked.value ? 1 : -1))
  }
}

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

async function toggleFollowAuthor() {
  const authorId = (video.value as any)?.author?.id
  if (!authorId || followSubmitting.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  try {
    followSubmitting.value = true
    const result = await UserApi.follow(authorId)
    authorFollowed.value = result.following
    ui.toast(result.following ? `已关注 ${authorName(video.value!)}` : `已取消关注 ${authorName(video.value!)}`, result.following ? 'success' : 'info')
  } catch (error: any) {
    ui.toast(error?.message || '关注状态更新失败', 'warning')
  } finally {
    followSubmitting.value = false
  }
}

const showBookmarkModal = ref(false)
function doFavorite() {
  if (!video.value) return
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  showBookmarkModal.value = true
}
function onBookmarkDone(result: { bookmarked: boolean }) {
  favorited.value = result.bookmarked
}

async function openAuthorDm() {
  const author = (video.value as any)?.author
  const peerId = author?.id
  if (!peerId) {
    ui.toast('当前作者暂未提供私信入口', 'warning')
    return
  }
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  try {
    await inbox.openDmThread({
      peerId,
      actorName: authorName(video.value!),
      actorAvatar: author?.avatar || null,
      subtitle: author?.username || '',
      actorSubtitle: author?.bio || `${authorName(video.value!)} · 创作者`,
      avatarColor: authorBg(video.value!)
    })
    ui.openMsgDrawer('dm')
  } catch (error: any) {
    ui.toast(error?.message || '私信入口打开失败', 'warning')
  }
}

async function shareCurrentVideo() {
  const text = window.location.href
  if (!navigator.clipboard) {
    ui.toast('当前环境不支持自动复制，请手动复制地址栏', 'warning')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    ui.toast('视频链接已复制到剪贴板', 'success')
  } catch {
    ui.toast('复制失败，请手动复制地址栏', 'warning')
  }
}

function sendComment() {
  if (!commentText.value.trim()) return
  ui.toast('评论已发布', 'success')
  commentText.value = ''
}

onMounted(() => {
  const id = route.params.id as string
  if (id) loadVideo(id)
})
</script>

<template>
  <div class="vd-page">
    <div v-if="isPreviewMode" class="preview-mode-bar">
      ⚠️ 预览模式 — 此内容尚未发布，仅供内容审核查看，普通用户无法访问
    </div>
    <!-- 返回按钮 -->
    <button class="vd-back" @click="goBack()">← 返回</button>

    <!-- 加载中 -->
    <div v-if="loading" class="vd-loading">
      <div class="vd-loading-player"></div>
      <div class="vd-loading-info">
        <div style="height:24px;background:var(--s3);border-radius:6px;width:60%;margin-bottom:12px"></div>
        <div style="height:14px;background:var(--s3);border-radius:4px;width:40%"></div>
      </div>
    </div>

    <!-- 视频内容 -->
    <template v-if="video && !loading">
      <div class="vd-layout">
        <div class="vd-main">
          <!-- 视频播放器 -->
          <div class="vd-player">
            <video
              v-if="(video as any).playUrl"
              :src="(video as any).playUrl"
              controls
              autoplay
              class="vd-video-el"
              :poster="video.cover"
            ></video>
            <div v-else class="vd-player-empty">
              <img v-if="video.cover" :src="video.cover" class="vd-player-poster" />
              <div class="vd-player-overlay">
                <span class="vd-player-chip">暂无播放源</span>
              </div>
            </div>
          </div>

          <!-- 标题 & 数据 -->
          <div class="vd-section">
            <h1 class="vd-title">{{ video.title }}</h1>
            <div class="vd-meta-row">
              <div class="vd-stats">
                <span>▶ {{ fmtCount(video.views || (video as any).viewsCount || 0) }} 播放</span>
                <span>{{ fmtDuration(video.duration) }}</span>
                <span>{{ fmtDate(video.publishedAt || (video as any).createdAt) }}</span>
              </div>
              <div class="vd-actions">
                <button class="vd-action" :class="{ primary: liked }" @click="doLike()">
                  👍 点赞 {{ fmtCount(video.likes || (video as any).likesCount || 0) }}
                </button>
                <button class="vd-action" :class="{ primary: rewarded }" @click="openRewardVideo()">
                  💰 {{ rewarding ? '处理中...' : rewarded ? `已投币 ${video.rewardPoints || 0}` : `投币 ${video.rewardPoints || 0}` }}
                </button>
                <button class="vd-action" :class="{ primary: favorited }" @click="doFavorite()">
                  {{ favorited ? '⭐' : '☆' }} 收藏
                </button>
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
                <button class="vd-action" @click="shareCurrentVideo()">
                  ↗ 分享
                </button>
              </div>
            </div>
          </div>

          <!-- 作者信息 -->
          <div class="vd-section">
            <div class="vd-author-card">
              <div class="vd-author-main">
                <div class="ava a44" :style="{ background: authorBg(video) }">{{ authorInitial(video) }}</div>
                <div class="vd-author-info">
                  <strong>{{ authorName(video) }}</strong>
                  <span>{{ (video.author as any)?.followersCount || 0 }} 粉丝</span>
                </div>
              </div>
              <div style="display:flex; gap:10px; align-items:center">
                <button class="btn btn-g btn-sm" @click="openAuthorDm()">私信</button>
                <button class="btn btn-p btn-sm" :class="{ 'btn-g': authorFollowed }" :disabled="followSubmitting" @click="toggleFollowAuthor()">{{ followSubmitting ? '处理中...' : authorFollowed ? '已关注' : '+ 关注' }}</button>
              </div>
            </div>
            <div v-if="video.description" class="vd-desc">{{ video.description }}</div>
            <div class="vd-tag-row">
              <span v-for="t in video.tags" :key="t" class="vd-tag">{{ t }}</span>
            </div>
          </div>

          <!-- 评论区 -->
          <div class="vd-section">
            <div class="vd-side-title" style="margin-bottom:14px">评论区</div>
            <div class="vd-comment-input">
              <input class="fi" v-model="commentText" placeholder="发一条友善的评论..." style="flex:1"
                     @keydown.enter="sendComment()" />
              <button class="btn btn-p btn-sm" @click="sendComment()">发送</button>
            </div>
            <div style="text-align:center;padding:24px 0;font-size:12px;color:var(--tx3)">暂无评论，来抢沙发吧</div>
          </div>
        </div>

        <!-- 右侧推荐 -->
        <aside class="vd-side">
          <div class="vd-side-card">
            <div class="vd-side-title">相关推荐</div>
            <div v-for="rec in recVideos" :key="rec.id"
                 class="vd-rec-item" @click="goVideoDetail(rec.id)">
              <div class="vd-rec-thumb">
                <img v-if="rec.cover" :src="rec.cover" alt="" />
                <span v-else style="font-size:24px">🎬</span>
                <span class="vd-rec-dur">{{ fmtDuration(rec.duration) }}</span>
              </div>
              <div class="vd-rec-body">
                <div class="vd-rec-title">{{ rec.title }}</div>
                <div class="vd-rec-meta">
                  {{ authorName(rec) }} · {{ fmtCount(rec.views) }} 播放
                </div>
              </div>
            </div>
            <div v-if="!recVideos.length" style="font-size:11px;color:var(--tx3);padding:8px 0">加载中…</div>
          </div>
        </aside>
      </div>
    </template>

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
.vd-page {
  flex: 1;
  padding: 18px 24px 40px;
  overflow-y: auto;
}

/* 返回按钮 */
.vd-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border-radius: 10px;
  border: .5px solid var(--bd);
  background: var(--s1);
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  margin-bottom: 14px;
  font-family: var(--fn);
  transition: all .15s;
}
.vd-back:hover { background: var(--s2); color: var(--tx); }

/* 加载骨架 */
.vd-loading { max-width: 900px; }
.vd-loading-player {
  aspect-ratio: 16/9;
  border-radius: 16px;
  background: var(--s2);
  margin-bottom: 16px;
  animation: pulse 1.5s ease-in-out infinite;
}
.vd-loading-info { padding: 0 4px; }
@keyframes pulse {
  0%, 100% { opacity: .6; }
  50% { opacity: .3; }
}

/* 布局 */
.vd-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 18px;
  align-items: start;
}
.vd-main { min-width: 0; }

/* 播放器 */
.vd-player {
  position: relative;
  aspect-ratio: 16/9;
  border-radius: 16px;
  overflow: hidden;
  background: #000;
  border: .5px solid rgba(255,255,255,.05);
}
.vd-video-el {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
}
.vd-player-empty {
  position: relative;
  width: 100%;
  height: 100%;
}
.vd-player-poster {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.vd-player-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0,0,0,.5);
}
.vd-player-chip {
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(0,0,0,.5);
  color: #fff;
  font-size: 12px;
  backdrop-filter: blur(8px);
}

/* 内容区块 */
.vd-section {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 16px;
  padding: 16px;
  margin-top: 14px;
}
.vd-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.35;
  margin: 0 0 10px;
}
.vd-meta-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.vd-stats {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--tx3);
  align-items: center;
}
.vd-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.vd-action {
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: .5px solid var(--bd);
  background: var(--bg);
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  font-family: var(--fn);
  transition: all .15s;
}
.vd-action:hover { background: var(--s2); color: var(--tx); }
.vd-action.primary { background: rgba(212,132,74,.14); color: var(--al); border-color: rgba(212,132,74,.38); }

/* 作者 */
.vd-author-card {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.vd-author-main {
  display: flex;
  gap: 12px;
  align-items: center;
  flex: 1;
  min-width: 220px;
  cursor: pointer;
}
.vd-author-info strong { display: block; font-size: 14px; color: var(--tx); margin-bottom: 4px; }
.vd-author-info span { font-size: 11px; color: var(--tx3); }
.vd-desc { font-size: 12px; color: var(--tx2); line-height: 1.85; margin-top: 14px; }
.vd-tag-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.vd-tag { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.03); border: .5px solid var(--bd); font-size: 11px; color: var(--tx3); }

/* 评论 */
.vd-comment-input { display: flex; gap: 10px; margin-bottom: 8px; }

/* 右侧推荐 */
.vd-side { display: flex; flex-direction: column; gap: 12px; position: sticky; top: 18px; }
.vd-side-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 16px; padding: 14px; }
.vd-side-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 12px; }
.vd-rec-item {
  display: flex;
  gap: 10px;
  padding: 8px;
  border-radius: 12px;
  cursor: pointer;
  transition: background .15s;
}
.vd-rec-item:hover { background: rgba(255,255,255,.03); }
.vd-rec-thumb {
  position: relative;
  width: 152px;
  aspect-ratio: 16/9;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--s2);
}
.vd-rec-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 10px;
}
.vd-rec-dur {
  position: absolute;
  right: 4px;
  bottom: 4px;
  background: rgba(0,0,0,.82);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 9px;
  color: #fff;
}
.vd-rec-body { flex: 1; min-width: 0; }
.vd-rec-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.5;
  margin-bottom: 6px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.vd-rec-meta { font-size: 10px; color: var(--tx3); line-height: 1.6; }

@media (max-width: 1100px) {
  .vd-layout { grid-template-columns: 1fr; }
  .vd-side { position: static; }
}
@media (max-width: 760px) {
  .vd-page { padding: 12px 14px 32px; }
  .vd-title { font-size: 18px; }
  .vd-player { border-radius: 12px; }
}
</style>

<style scoped>
.preview-mode-bar {
  position: sticky;
  top: 0;
  z-index: 100;
  background: #f59e0b;
  color: #1c1917;
  text-align: center;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
</style>
