<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { VideoApi, SiteConfigApi } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'
import type { Video } from '@/types'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

/* ── 列表状态 ── */
const videos = ref<Video[]>([])
const loading = ref(false)
const page = ref(1)
const hasMore = ref(true)
const activeChip = ref('推荐')
const activeFilter = ref('综合')

/* ── 详情状态 ── */
const currentVideo = ref<Video | null>(null)
const showDetail = ref(false)
const commentText = ref('')
const liked = ref(false)
const favorited = ref(false)

/* ── 推荐列表（详情页右侧） ── */
const recVideos = ref<Video[]>([])

/* ── 格式化工具 ── */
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
  return new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}
function authorInitial(v: Video) {
  const name = (v.author as any)?.nickname || (v.author as any)?.name || (v.author as any)?.username || '?'
  return name.slice(0, 1).toUpperCase()
}
function authorName(v: Video) {
  return (v.author as any)?.nickname || (v.author as any)?.name || (v.author as any)?.username || '未知'
}
function authorBg(v: Video) {
  const name = authorName(v)
  const hue = name.charCodeAt(0) * 37 % 360
  return `hsl(${hue}, 55%, 40%)`
}

/* ── 加载列表 ── */
async function loadList() {
  loading.value = true
  try {
    const res = await VideoApi.list({ page: page.value, pageSize: 12 })
    if (page.value === 1) {
      videos.value = res.items
    } else {
      videos.value.push(...res.items)
    }
    hasMore.value = res.hasMore
  } catch (e) {
    console.warn('[VideoView] load failed', e)
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (!hasMore.value || loading.value) return
  page.value++
  await loadList()
}

/* ── 打开视频详情 ── */
function openVideoDetail(id: string) {
  router.push({ name: 'videoDetail', params: { id } })
}

async function loadRecs() {
  try {
    const res = await VideoApi.list({ page: 1, pageSize: 4 })
    recVideos.value = res.items.filter(v => v.id !== currentVideo.value?.id).slice(0, 3)
  } catch { /* ignore */ }
}

function backToList() {
  showDetail.value = false
  currentVideo.value = null
  router.replace({ name: 'video' })
}

async function doLike() {
  if (!currentVideo.value) return
  liked.value = !liked.value
  ui.toast(liked.value ? '已点赞' : '取消点赞', 'success')
}
function doFavorite() {
  favorited.value = !favorited.value
  ui.toast(favorited.value ? '已收藏' : '取消收藏', 'success')
}
function sendComment() {
  if (!commentText.value.trim()) return
  ui.toast('评论已发布', 'success')
  commentText.value = ''
}

/* ── 热门榜单（取前4） ── */
const rankList = computed(() =>
  [...videos.value].sort((a, b) => b.views - a.views).slice(0, 4)
)

/* ── 视频 Banner 轮播 ── */
interface BannerSlide { url: string; link?: string }
const bannerSlides = ref<BannerSlide[]>([])
const bannerIndex = ref(0)
let bannerTimer: ReturnType<typeof setInterval> | null = null

function startBannerTimer() {
  if (bannerTimer) clearInterval(bannerTimer)
  if (bannerSlides.value.length > 1) {
    bannerTimer = setInterval(() => {
      bannerIndex.value = (bannerIndex.value + 1) % bannerSlides.value.length
    }, 4000)
  }
}

function goBanner(idx: number) {
  bannerIndex.value = idx
  if (bannerTimer) clearInterval(bannerTimer)
  startBannerTimer()
}

function clickBanner() {
  const slide = bannerSlides.value[bannerIndex.value]
  if (slide?.link) window.open(slide.link, '_blank')
}

/* ── 初始化 ── */
onMounted(async () => {
  await loadList()
  // 如果 URL 带了 ?id=xxx，直接打开详情
  const qid = route.query.id as string
  if (qid) {
    openVideoDetail(qid)
  }
  try {
    const res = await SiteConfigApi.get('video_banner')
    if (Array.isArray(res?.value) && res.value.length) {
      bannerSlides.value = res.value.map((s: any) => ({
        url: s.serverUrl || s.imageUrl || s.url || '',
        link: s.link || '',
      }))
      startBannerTimer()
    }
  } catch {
    // 无 Banner 时保持默认文案
  }
})

function handleContentSync(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; contentType?: string }>).detail
  if (detail?.type === 'content.reviewed' && (!detail.contentType || detail.contentType === 'video')) {
    page.value = 1
    void loadList()
  }
}

window.addEventListener('kpbl:content-sync', handleContentSync)

onBeforeUnmount(() => {
  window.removeEventListener('kpbl:content-sync', handleContentSync)
})

// 监听路由 query 变化
watch(() => route.query.id, (newId) => {
  if (newId && typeof newId === 'string') {
    openVideoDetail(newId)
  }
})
</script>

<template>
  <div id="page-video" class="page on" style="flex-direction:column; overflow:hidden">
    <!-- ── 顶部工具栏 ── -->
    <div class="video-topbar">
      <span class="video-topbar-title">🎬 视频专区</span>
      <div class="video-top-tabs">
        <button v-for="chip in ['推荐','前沿','实战','Agent']" :key="chip"
                class="video-chip" :class="{ on: activeChip === chip }"
                @click="activeChip = chip">{{ chip }}</button>
      </div>
      <div class="mini-srch" style="margin-left:auto; width:220px">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
        <input placeholder="搜索视频..." />
      </div>
    </div>

    <div class="video-shell">
      <!-- ── 列表页 ── -->
      <div id="video-list-view" class="video-list-view" :class="{ hidden: showDetail }">
        <!-- Hero 区域 -->
        <div class="video-feed-spotlight">
          <!-- Banner 轮播（有图时）/ 默认文案（无图时） -->
          <div v-if="bannerSlides.length" class="video-focus-card video-banner-card" :style="{ cursor: bannerSlides[bannerIndex]?.link ? 'pointer' : 'default' }" @click="clickBanner">
            <img :src="bannerSlides[bannerIndex].url" class="video-banner-img" alt="Banner" />
            <!-- 轮播指示点 -->
            <div v-if="bannerSlides.length > 1" class="video-banner-dots">
              <span v-for="(_, i) in bannerSlides" :key="i" class="video-banner-dot" :class="{ on: i === bannerIndex }" @click.stop="goBanner(i)"></span>
            </div>
          </div>
          <div v-else class="video-focus-card">
            <div class="video-focus-top">
              <div class="video-focus-kicker">AI 技术视频专区 · 高质量原创内容</div>
              <div class="video-focus-title">精选 AI 领域技术视频，从入门教程到前沿解析</div>
              <div class="video-focus-desc">涵盖 LLM、Diffusion、Agent、RAG 等热门方向，由社区优质创作者出品。支持在线播放、点赞收藏和评论互动。</div>
            </div>
            <div class="video-focus-actions">
              <button v-if="videos.length" class="btn btn-p btn-sm" @click="openVideoDetail(videos[0].id)">观看热门视频</button>
            </div>
          </div>
          <div class="video-rank-card">
            <div class="video-rank-title">本周热视频榜</div>
            <div class="video-rank-sub">按播放量排序</div>
            <template v-if="rankList.length">
              <div v-for="(r, i) in rankList" :key="r.id" class="video-rank-item" @click="openVideoDetail(r.id)">
                <span class="video-rank-num">{{ i + 1 }}</span>
                <div class="video-rank-copy">
                  <strong>{{ r.title }}</strong>
                  <span>{{ fmtCount(r.views) }} 播放 · {{ fmtCount(r.likes) }} 点赞</span>
                </div>
              </div>
            </template>
            <div v-else style="font-size:11px;color:var(--tx3);padding:8px 0">加载中…</div>
          </div>
        </div>

        <!-- 筛选工具栏 -->
        <div class="video-feed-toolbar">
          <div class="video-feed-copy">
            <strong>为你推荐</strong>
            <span>{{ videos.length }} 个视频</span>
          </div>
          <div class="video-feed-filters">
            <button v-for="f in ['综合','最新发布','播放最多']" :key="f"
                    class="video-chip" :class="{ on: activeFilter === f }"
                    @click="activeFilter = f">{{ f }}</button>
          </div>
        </div>

        <!-- 视频卡片网格 -->
        <div class="vid-grid">
          <!-- 加载骨架 -->
          <template v-if="loading && !videos.length">
            <div v-for="i in 6" :key="i" class="vid-card" style="opacity:.5">
              <div class="vid-thumb" style="background:var(--s2)"></div>
              <div class="vid-meta" style="padding:12px">
                <div style="width:28px;height:28px;border-radius:50%;background:var(--s3)"></div>
                <div style="flex:1">
                  <div style="height:12px;background:var(--s3);border-radius:4px;width:80%;margin-bottom:8px"></div>
                  <div style="height:10px;background:var(--s3);border-radius:4px;width:50%"></div>
                </div>
              </div>
            </div>
          </template>

          <div v-for="v in videos" :key="v.id" class="vid-card" @click="openVideoDetail(v.id)">
            <div class="vid-thumb">
              <img v-if="v.cover" :src="v.cover" alt="" class="vid-thumb-img" />
              <div v-else class="vid-thumb-placeholder">🎬</div>
              <div class="vid-play">▶</div>
              <div class="vid-dur">{{ fmtDuration(v.duration) }}</div>
              <div class="vid-statbar">
                <span>{{ fmtCount(v.views) }} 播放</span>
                <span>{{ fmtCount(v.likes) }} 点赞</span>
              </div>
            </div>
            <div class="vid-meta">
              <div class="ava a28" :style="{ background: authorBg(v), fontSize: '10px' }">{{ authorInitial(v) }}</div>
              <div class="vid-copy">
                <div class="vid-author">
                  <span>{{ authorName(v) }}</span>
                  <span>·</span>
                  <span>{{ fmtDate(v.publishedAt) }}</span>
                </div>
                <div class="vid-title">{{ v.title }}</div>
                <div class="vid-info">
                  <span v-for="t in v.tags.slice(0, 3)" :key="t">{{ t }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 加载更多 -->
        <div v-if="hasMore && videos.length" class="load-more" @click="loadMore">
          <span v-if="loading">加载中…</span>
          <span v-else>加载更多</span>
        </div>
        <div v-if="!hasMore && videos.length" class="no-more">已经到底了</div>
      </div>

      <!-- ── 详情页 ── -->
      <div id="video-detail-view" class="video-detail" :class="{ active: showDetail }">
        <template v-if="currentVideo">
          <button class="vd-back" @click="backToList()">← 返回列表</button>
          <div class="vd-layout">
            <div class="vd-main">
              <!-- 视频播放器 -->
              <div class="vd-player">
                <video
                  v-if="(currentVideo as any).playUrl"
                  :src="(currentVideo as any).playUrl"
                  controls
                  autoplay
                  class="vd-video-el"
                  :poster="currentVideo.cover"
                ></video>
                <div v-else class="vd-player-screen" :style="{ backgroundImage: `url(${currentVideo.cover})`, backgroundSize: 'cover', backgroundPosition: 'center' }">
                  <div class="vd-player-overlay">
                    <div class="vd-player-chip">暂无播放源</div>
                  </div>
                </div>
              </div>

              <!-- 标题 & 数据 -->
              <div class="vd-section">
                <h2 class="vd-title">{{ currentVideo.title }}</h2>
                <div class="vd-meta-row">
                  <div class="vd-stats">
                    <span>▶ {{ fmtCount(currentVideo.views || (currentVideo as any).viewsCount || 0) }} 播放</span>
                    <span>{{ fmtDuration(currentVideo.duration) }}</span>
                    <span>{{ fmtDate(currentVideo.publishedAt || (currentVideo as any).createdAt) }}</span>
                    <span class="tag t-gn">已审核</span>
                  </div>
                  <div class="vd-actions">
                    <button class="vd-action" :class="{ primary: liked }" @click="doLike()">
                      {{ liked ? '👍' : '👍' }} 点赞 {{ fmtCount(currentVideo.likes || (currentVideo as any).likesCount || 0) }}
                    </button>
                    <button class="vd-action" :class="{ primary: favorited }" @click="doFavorite()">
                      {{ favorited ? '⭐' : '☆' }} 收藏
                    </button>
                    <button class="vd-action" @click="ui.toast('已复制分享链接', 'success')">
                      ↗ 分享
                    </button>
                  </div>
                </div>
              </div>

              <!-- 作者信息 -->
              <div class="vd-section">
                <div class="vd-author-card">
                  <div class="vd-author-main">
                    <div class="ava a44" :style="{ background: authorBg(currentVideo) }">{{ authorInitial(currentVideo) }}</div>
                    <div class="vd-author-info">
                      <strong>{{ authorName(currentVideo) }}</strong>
                      <span>{{ (currentVideo.author as any)?.followersCount || 0 }} 粉丝</span>
                    </div>
                  </div>
                  <div style="display:flex; gap:10px; align-items:center">
                    <button class="btn btn-g btn-sm" @click="ui.toast('已私信 UP 主', 'success')">私信</button>
                    <button class="btn btn-p btn-sm" @click="ui.toast('已关注', 'success')">+ 关注</button>
                  </div>
                </div>
                <div v-if="currentVideo.description || (currentVideo as any).description" class="vd-desc">
                  {{ currentVideo.description || (currentVideo as any).description }}
                </div>
                <div class="vd-tag-row">
                  <span v-for="t in currentVideo.tags" :key="t" class="vd-tag">{{ t }}</span>
                </div>
              </div>

              <!-- 评论区 -->
              <div class="vd-section">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px">
                  <div class="vd-side-title" style="margin-bottom:0">评论区</div>
                </div>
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
                     class="vd-rec-item" @click="openVideoDetail(rec.id)">
                  <div class="vd-rec-thumb">
                    <img v-if="rec.cover" :src="rec.cover" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:10px" />
                    <span v-else style="font-size:24px">🎬</span>
                  </div>
                  <div class="vd-rec-body">
                    <div class="vd-rec-title">{{ rec.title }}</div>
                    <div class="vd-rec-meta">
                      {{ authorName(rec) }} · {{ fmtDuration(rec.duration) }}
                    </div>
                  </div>
                </div>
                <div v-if="!recVideos.length" style="font-size:11px;color:var(--tx3);padding:8px 0">加载中…</div>
              </div>
            </aside>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 顶部工具栏 ── */
.video-topbar {
  flex-shrink: 0;
  height: 46px;
  border-bottom: .5px solid var(--bd);
  display: flex;
  align-items: center;
  padding: 0 16px;
  gap: 12px;
  background: var(--bg);
}
.video-topbar-title { font-size: 13px; font-weight: 600; color: var(--tx); white-space: nowrap; }
.video-top-tabs { display: flex; gap: 4px; }
.video-chip {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: .5px solid var(--bd);
  background: transparent;
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  font-family: var(--fn);
  transition: all .15s;
}
.video-chip.on, .video-chip:hover { background: var(--s2); color: var(--tx); border-color: var(--bd2); }
.video-chip.on { color: var(--amber); border-color: rgba(212,132,74,.4); }

/* ── Shell ── */
.video-shell { flex: 1; overflow-y: auto; padding: 0 18px 24px; }
.video-list-view { display: block; }
.video-list-view.hidden { display: none; }

/* ── Spotlight ── */
.video-feed-spotlight {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 16px;
  padding: 18px 0 14px;
}
.video-focus-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 16px;
}
.video-banner-card { padding: 0; overflow: hidden; position: relative; min-height: 160px; }
.video-banner-img { width: 100%; height: 100%; object-fit: cover; border-radius: 14px; display: block; }
.video-banner-dots { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); display: flex; gap: 6px; }
.video-banner-dot { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,.45); cursor: pointer; transition: background .2s; }
.video-banner-dot.on { background: #fff; }
.video-focus-kicker { font-size: 10px; color: var(--amber); font-weight: 500; margin-bottom: 6px; }
.video-focus-title { font-size: 20px; font-weight: 700; color: var(--tx); line-height: 1.4; margin-bottom: 10px; }
.video-focus-desc { font-size: 12px; color: var(--tx2); line-height: 1.8; }
.video-focus-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.video-rank-card {
  background: var(--s1);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 16px 18px;
}
.video-rank-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 4px; }
.video-rank-sub { font-size: 11px; color: var(--tx3); margin-bottom: 12px; }
.video-rank-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 0;
  border-top: .5px solid var(--bd);
  cursor: pointer;
  transition: background .12s;
}
.video-rank-item:hover { background: rgba(255,255,255,.02); }
.video-rank-num { font-size: 16px; font-weight: 700; color: var(--amber); min-width: 20px; }
.video-rank-copy strong { display: block; font-size: 12px; color: var(--tx); line-height: 1.5; }
.video-rank-copy span { font-size: 10px; color: var(--tx3); }

/* ── Feed toolbar ── */
.video-feed-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0 12px;
  border-bottom: .5px solid var(--bd);
  margin-bottom: 14px;
}
.video-feed-copy strong { font-size: 13px; color: var(--tx); margin-right: 8px; }
.video-feed-copy span { font-size: 11px; color: var(--tx3); }
.video-feed-filters { display: flex; gap: 6px; }

/* ── 视频卡片 ── */
.vid-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 16px;
}
.vid-card {
  background: linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,.015));
  border: .5px solid var(--bd);
  border-radius: 16px;
  overflow: hidden;
  cursor: pointer;
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
}
.vid-card:hover { transform: translateY(-4px); box-shadow: 0 16px 36px rgba(0,0,0,.24); border-color: rgba(212,132,74,.3); }
.vid-thumb {
  position: relative;
  aspect-ratio: 16/9;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 34px;
  color: #fff;
  overflow: hidden;
  background: var(--s2);
}
.vid-thumb-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.vid-thumb-placeholder {
  font-size: 48px;
  opacity: .5;
}
.vid-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0,0,0,.02), rgba(0,0,0,.06) 44%, rgba(0,0,0,.76) 100%);
  pointer-events: none;
}
.vid-play {
  position: absolute;
  left: 12px;
  bottom: 12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(0,0,0,.56);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  color: #fff;
  backdrop-filter: blur(10px);
  z-index: 2;
}
.vid-dur {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 2;
  background: rgba(0,0,0,.82);
  padding: 3px 7px;
  border-radius: 6px;
  font-size: 10px;
  color: #fff;
}
.vid-statbar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  padding: 26px 12px 10px;
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 10px;
  color: rgba(255,255,255,.92);
  background: linear-gradient(0deg, rgba(0,0,0,.6), transparent);
}
.vid-meta { display: flex; gap: 10px; align-items: flex-start; padding: 12px 12px 14px; }
.vid-copy { flex: 1; min-width: 0; }
.vid-author { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--tx3); margin-bottom: 6px; }
.vid-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.5;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 42px;
}
.vid-info { display: flex; flex-wrap: wrap; gap: 10px; font-size: 10px; color: var(--tx3); }

/* ── 加载更多 ── */
.load-more {
  text-align: center;
  padding: 16px 0;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  transition: color 0.2s;
}
.load-more:hover { color: var(--amber); }
.no-more {
  text-align: center;
  padding: 16px 0;
  font-size: 11px;
  color: var(--tx3);
}

/* ── 详情页 ── */
.video-detail { display: none; padding: 18px 0 24px; }
.video-detail.active { display: block; }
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
.vd-layout { display: grid; grid-template-columns: minmax(0,1fr) 360px; gap: 18px; align-items: start; }
.vd-main { min-width: 0; }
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
.vd-player-screen {
  position: absolute;
  inset: 0;
}
.vd-player-overlay {
  position: absolute;
  inset: 0;
  padding: 20px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  background: rgba(0,0,0,.5);
}
.vd-player-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: max-content;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(0,0,0,.46);
  color: #fff;
  font-size: 11px;
  backdrop-filter: blur(8px);
}
.vd-section { background: var(--s1); border: .5px solid var(--bd); border-radius: 16px; padding: 16px; margin-top: 14px; }
.vd-title { font-size: 22px; font-weight: 700; color: var(--tx); line-height: 1.35; margin: 0 0 10px; }
.vd-meta-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.vd-stats { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--tx3); }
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
.vd-author-card { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
.vd-author-main { display: flex; gap: 12px; align-items: center; flex: 1; min-width: 220px; cursor: pointer; }
.vd-author-info strong { display: block; font-size: 14px; color: var(--tx); margin-bottom: 4px; }
.vd-author-info span { font-size: 11px; color: var(--tx3); }
.vd-desc { font-size: 12px; color: var(--tx2); line-height: 1.85; margin-top: 14px; }
.vd-tag-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.vd-tag { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.03); border: .5px solid var(--bd); font-size: 11px; color: var(--tx3); }
.vd-comment-input { display: flex; gap: 10px; margin-bottom: 8px; }
.vd-side { display: flex; flex-direction: column; gap: 12px; position: sticky; top: 0; }
.vd-side-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 16px; padding: 14px; }
.vd-side-title { font-size: 13px; font-weight: 600; color: var(--tx); margin-bottom: 12px; }
.vd-rec-item { display: flex; gap: 10px; padding: 8px; border-radius: 12px; cursor: pointer; transition: background .15s; }
.vd-rec-item:hover { background: rgba(255,255,255,.03); }
.vd-rec-thumb {
  width: 152px;
  aspect-ratio: 16/9;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  color: #fff;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--s2);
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

/* ── mini-srch ── */
.mini-srch{background:var(--s2);border:.5px solid var(--bd2);border-radius:6px;padding:5px 9px;display:flex;align-items:center;gap:6px;font-size:11px}
.mini-srch input{background:none;border:none;color:var(--tx);font-size:11px;font-family:var(--fn);outline:none;flex:1;min-width:0}
.mini-srch input::placeholder{color:var(--tx3)}

@media (max-width: 1100px) {
  .video-feed-spotlight { grid-template-columns: 1fr; }
  .vd-layout { grid-template-columns: 1fr; }
  .vd-side { position: static; }
  .vd-rec-thumb { width: 132px; }
}
@media (max-width: 760px) {
  .video-top-tabs { display: none; }
  .vid-grid { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 14px; }
  .vd-title { font-size: 18px; }
}
@media (max-width: 560px) {
  .video-shell { padding: 0 12px 18px; }
  .vid-grid { grid-template-columns: 1fr; }
  .vd-player { border-radius: 12px; }
  .vd-section { padding: 12px; }
}
</style>
