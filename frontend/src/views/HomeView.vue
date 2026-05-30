<!-- 中文：首页视图。展示站点公告、热门内容、推荐入口、统计数据等综合信息流。 -->
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { PostApi, VideoApi, FeedbackApi, SiteConfigApi } from '@/api/endpoints'
import type { Post, Video } from '@/types'
import { useUiStore } from '@/stores/ui'

const router = useRouter()
const ui = useUiStore()

/* ---- 统一 Feed 项类型 ---- */
interface FeedItem {
  _kind: 'post' | 'video'
  id: string
  title: string
  excerpt: string
  cover?: string
  authorName: string
  authorUsername: string
  authorAvatar?: string
  tags: string[]
  type: string
  views: number
  likes: number
  comments: number
  duration?: number
  playUrl?: string
  isLiked?: boolean
  createdAt: string
  /* 保留原始对象用于特殊操作 */
  _raw: Post | Video
}

function postToFeed(p: Post): FeedItem {
  return {
    _kind: 'post',
    id: p.id,
    title: p.title,
    excerpt: p.excerpt || '',
    cover: p.cover,
    authorName: p.author.nickname || p.author.username,
    authorUsername: p.author.username,
    authorAvatar: p.author.avatar,
    tags: p.tags || [],
    type: p.type,
    views: p.views,
    likes: p.likes,
    comments: p.comments,
    isLiked: p.isLiked,
    createdAt: p.createdAt,
    _raw: p
  }
}

function videoToFeed(v: Video): FeedItem {
  const author = v.author as any
  return {
    _kind: 'video',
    id: v.id,
    title: v.title,
    excerpt: v.description || '',
    cover: v.cover,
    authorName: author?.nickname || author?.name || author?.username || '未知',
    authorUsername: author?.username || author?.name || '',
    authorAvatar: author?.avatar,
    tags: v.tags || [],
    type: 'video',
    views: v.views,
    likes: v.likes,
    comments: 0,
    duration: v.duration,
    playUrl: v.playUrl,
    createdAt: v.publishedAt,
    _raw: v
  }
}

type FeedTab = 'recommend' | 'following' | 'latest' | 'featured' | 'video'
const tab = ref<FeedTab>('recommend')
const feedItems = ref<FeedItem[]>([])
const hot = ref<Post[]>([])
const trending = ref<Array<{ tag: string; count: number }>>([])
const videoItems = ref<Video[]>([])
const videoLoading = ref(false)
const loading = ref(false)
const feedbackText = ref('')
const feedbackCategory = ref<'feature' | 'bug' | 'ux' | 'other'>('feature')
const feedbackSubmitting = ref(false)
/* ---- 平台公告（动态加载） ---- */
const siteAnnouncement = ref<{ title: string; content: string } | null>(null)
let announcementRefreshTimer: number | null = null
const page = ref(1)
const hasMore = ref(true)
const total = ref(0)

/* ---- 热门话题过滤 ---- */
const activeTag = ref<string | null>(null)

function toggleTag(tag: string) {
  if (activeTag.value === tag) {
    activeTag.value = null
  } else {
    activeTag.value = tag
  }
  page.value = 1
  load()
}

/* ---- 根据 tag 过滤或直接展示 ---- */
const displayItems = computed(() => {
  if (activeTag.value) {
    return feedItems.value.filter(item =>
      item.tags?.some(t => t.toLowerCase().includes(activeTag.value!.toLowerCase())) ||
      item.title.toLowerCase().includes(activeTag.value!.toLowerCase())
    )
  }
  return feedItems.value
})

async function load() {
  loading.value = true
  try {
    if (tab.value === 'video') {
      // 视频 Tab 使用独立的 Video API
      videoLoading.value = true
      const res = await VideoApi.list({ page: page.value, pageSize: 20 })
      videoItems.value = res.items
      hasMore.value = res.hasMore
      total.value = res.total
      feedItems.value = []
      videoLoading.value = false
    } else {
      // 非视频 Tab：加载帖子 + 混入视频
      const q: Record<string, unknown> = { tab: tab.value, page: page.value, pageSize: 20 }
      if (activeTag.value) q.tag = activeTag.value

      // 并行加载帖子和视频
      const [postRes, videoRes] = await Promise.all([
        PostApi.list(q),
        // 仅推荐/最新/热门 Tab 混入视频，关注/精选不混入
        (tab.value === 'recommend' || tab.value === 'latest' || tab.value === 'featured')
          ? VideoApi.list({ page: 1, pageSize: 6 }).catch(() => ({ items: [] as Video[], hasMore: false, total: 0 }))
          : Promise.resolve({ items: [] as Video[], hasMore: false, total: 0 })
      ])

      // 转换为统一 FeedItem
      const postFeeds = postRes.items
        .filter((p: Post) => p.type !== 'video') // 过滤掉 Post 表中的 VIDEO 类型（旧数据）
        .map(postToFeed)
      const videoFeeds = page.value === 1
        ? videoRes.items.map(videoToFeed)
        : [] // 只在第一页混入视频

      // 合并并按时间排序
      const merged = [...postFeeds, ...videoFeeds]
      merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

      feedItems.value = merged
      hasMore.value = postRes.hasMore
      total.value = postRes.total
      videoItems.value = []
    }
  } catch (e) {
    console.warn('[HomeView] load failed, using empty list', e)
    feedItems.value = []
    videoItems.value = []
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (!hasMore.value || loading.value) return
  page.value++
  loading.value = true
  try {
    const q: Record<string, unknown> = { tab: tab.value, page: page.value, pageSize: 20 }
    if (activeTag.value) q.tag = activeTag.value
    const res = await PostApi.list(q)
    const newFeeds = res.items
      .filter((p: Post) => p.type !== 'video')
      .map(postToFeed)
    feedItems.value.push(...newFeeds)
    hasMore.value = res.hasMore
  } catch {
    page.value--
  } finally {
    loading.value = false
  }
}

function applyAnnouncementConfig(value: any) {
  if (value?.title) {
    siteAnnouncement.value = { title: value.title, content: value.content || '' }
  } else {
    siteAnnouncement.value = null
  }
}

async function loadSiteAnnouncement() {
  try {
    const res = await SiteConfigApi.get('announcement')
    applyAnnouncementConfig(res?.value)
  } catch {
    // 无公告时保持默认
  }
}

async function loadAside() {
  const [hotResult, trendingResult] = await Promise.allSettled([
    PostApi.hot(),
    PostApi.trending(),
    loadSiteAnnouncement(),
  ])
  hot.value = hotResult.status === 'fulfilled' ? hotResult.value : []
  trending.value = trendingResult.status === 'fulfilled' ? trendingResult.value : []
}

function handleSiteConfigUpdated(event: Event) {
  const detail = (event as CustomEvent<{ key?: string; value?: any }>).detail
  if (detail?.key !== 'announcement') return
  applyAnnouncementConfig(detail.value)
}

function handleContentSync(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; contentType?: string; action?: string }>).detail
  if (!detail) return
  // 审核通过、下架、恢复上架时自动刷新帖子列表
  if (detail.type === 'content.reviewed') {
    load()
    loadAside()
  }
}

onMounted(() => {
  window.addEventListener('kpbl:site-config-updated', handleSiteConfigUpdated)
  window.addEventListener('kpbl:content-sync', handleContentSync)
  load()
  loadAside()
  announcementRefreshTimer = window.setInterval(loadSiteAnnouncement, 45000)
})

onBeforeUnmount(() => {
  window.removeEventListener('kpbl:site-config-updated', handleSiteConfigUpdated)
  window.removeEventListener('kpbl:content-sync', handleContentSync)
  if (announcementRefreshTimer) window.clearInterval(announcementRefreshTimer)
  announcementRefreshTimer = null
})

function switchTab(t: FeedTab) {
  tab.value = t
  activeTag.value = null
  page.value = 1
  load()
}

async function toggleLike(item: FeedItem) {
  if (item._kind === 'post') {
    try {
      const r = await PostApi.like(item.id)
      item.isLiked = r.liked
      item.likes = r.likes
    } catch {
      item.isLiked = !item.isLiked
      item.likes += item.isLiked ? 1 : -1
    }
  } else {
    // 视频点赞 - 简单切换
    item.isLiked = !item.isLiked
    item.likes += item.isLiked ? 1 : -1
  }
}

function goFeedItem(item: FeedItem) {
  if (item._kind === 'video') {
    router.push({ name: 'videoDetail', params: { id: item.id } })
  } else {
    router.push({ name: 'post', params: { id: item.id } })
  }
}

function goVideo(v: Video) {
  router.push({ name: 'videoDetail', params: { id: v.id } })
}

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

function videoAuthorName(v: Video) {
  return (v.author as any)?.nickname || (v.author as any)?.name || (v.author as any)?.username || '未知'
}

function videoAuthorBg(v: Video) {
  const name = videoAuthorName(v)
  return `hsl(${name.charCodeAt(0) * 37 % 360}, 55%, 40%)`
}

function authorBg(name: string) {
  return `hsl(${(name || '').charCodeAt(0) * 37 % 360}, 55%, 45%)`
}

async function submitFeedback() {
  if (!feedbackText.value.trim()) return
  if (feedbackSubmitting.value) return
  feedbackSubmitting.value = true
  try {
    await FeedbackApi.submit({ category: feedbackCategory.value, content: feedbackText.value.trim() })
    feedbackText.value = ''
    ui.toast('🎉 反馈已提交，感谢你的参与！', 'success')
  } catch (e: any) {
    ui.toast(e?.message || '提交失败，请稍后重试', 'error')
  } finally {
    feedbackSubmitting.value = false
  }
}

const hotTopics = computed(() =>
  hot.value.length ? hot.value.filter(p => p.type !== 'video').slice(0, 7) : []
)

const trendingTags = computed(() =>
  trending.value.length ? trending.value : []
)

function formatTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3600000)
  if (h < 1) return '刚刚'
  if (h < 24) return `${h}小时前`
  return `${Math.floor(h / 24)}天前`
}
</script>

<template>
  <div id="page-home" class="page on" style="flex-direction:row">
    <!-- 主 Feed 区 -->
    <div class="hfeed">
      <div class="ftabs">
        <div class="ftab" :class="{ on: tab === 'recommend' }" @click="switchTab('recommend')">推荐</div>
        <div class="ftab" :class="{ on: tab === 'following' }" @click="switchTab('following')">关注</div>
        <div class="ftab" :class="{ on: tab === 'latest' }" @click="switchTab('latest')">最新</div>
        <div class="ftab" :class="{ on: tab === 'featured' }" @click="switchTab('featured')">热门</div>
        <div class="ftab" :class="{ on: tab === 'video' }" @click="switchTab('video')">视频</div>
      </div>

      <!-- 当前过滤话题提示 -->
      <div v-if="activeTag" class="active-tag-bar">
        <span class="active-tag-label">当前话题：</span>
        <span class="active-tag-name">{{ activeTag }}</span>
        <button class="active-tag-clear" @click="activeTag = null; page = 1; load()">✕ 清除筛选</button>
      </div>

      <div class="flist">
        <!-- 视频 Tab 内容 -->
        <template v-if="tab === 'video'">
          <template v-if="loading && !videoItems.length">
            <div v-for="i in 3" :key="i" class="pcard" style="opacity:.5">
              <div class="pmeta">
                <div class="ava a20" style="background:var(--s3)"></div>
                <span style="color:var(--tx3);font-size:11px">加载中…</span>
              </div>
              <div class="ptitle" style="background:var(--s2);height:16px;border-radius:4px;width:60%">&nbsp;</div>
            </div>
          </template>

          <article v-for="v in videoItems" :key="v.id" class="pcard video-pcard" @click="goVideo(v)">
            <div class="pmeta">
              <div class="ava a20" :style="{ background: videoAuthorBg(v) }">{{ videoAuthorName(v).slice(0,1).toUpperCase() }}</div>
              <span style="font-size:11px; color:var(--tx2)">{{ videoAuthorName(v) }}</span>
              <div class="dot"></div>
              <span style="font-size:10.5px; color:var(--tx3)">{{ formatTime(v.publishedAt) }}</span>
              <span class="tag t-bl" style="margin-left:auto">🎬 视频</span>
            </div>
            <div class="video-card-body">
              <div class="video-card-thumb">
                <img v-if="v.cover" :src="v.cover" alt="" />
                <div v-else class="video-card-thumb-ph">🎬</div>
                <span class="video-card-dur">{{ fmtDuration(v.duration) }}</span>
              </div>
              <div class="video-card-info">
                <div class="ptitle">{{ v.title }}</div>
                <div v-if="v.description" class="pexc">{{ v.description }}</div>
                <div v-if="v.tags?.length" class="ptags">
                  <span class="tag" v-for="t in v.tags.slice(0,3)" :key="t">{{ t }}</span>
                </div>
              </div>
            </div>
            <div class="pstats">
              <span>👁 {{ fmtCount(v.views) }}</span>
              <span>👍 {{ fmtCount(v.likes) }}</span>
              <span>⏱ {{ fmtDuration(v.duration) }}</span>
            </div>
          </article>

          <div v-if="hasMore && videoItems.length" class="load-more" @click="loadMore">
            <span v-if="loading">加载中…</span>
            <span v-else>加载更多</span>
          </div>
          <div v-if="!hasMore && videoItems.length" class="no-more">已经到底了</div>
          <div v-if="!loading && !videoItems.length" style="text-align:center; padding:48px 0">
            <div style="font-size:32px; margin-bottom:8px">🎬</div>
            <div style="font-size:13px; color:var(--tx2)">暂无视频内容</div>
          </div>
        </template>

        <!-- 混合 Feed 内容（帖子 + 视频） -->
        <template v-else>
        <template v-if="loading && !feedItems.length">
          <div v-for="i in 3" :key="i" class="pcard" style="opacity:.5">
            <div class="pmeta">
              <div class="ava a20" style="background:var(--s3)"></div>
              <span style="color:var(--tx3);font-size:11px">加载中…</span>
            </div>
            <div class="ptitle" style="background:var(--s2);height:16px;border-radius:4px;width:60%">&nbsp;</div>
          </div>
        </template>

        <!-- 视频类型 Feed 项 -->
        <template v-for="item in displayItems" :key="item.id">
          <article v-if="item._kind === 'video'" class="pcard video-pcard" @click="goFeedItem(item)">
            <div class="pmeta">
              <div class="ava a20" :style="{ background: authorBg(item.authorUsername) }">{{ item.authorName.slice(0,1).toUpperCase() }}</div>
              <span style="font-size:11px; color:var(--tx2)">{{ item.authorName }}</span>
              <div class="dot"></div>
              <span style="font-size:10.5px; color:var(--tx3)">{{ formatTime(item.createdAt) }}</span>
              <span class="tag t-bl" style="margin-left:auto">🎬 视频</span>
            </div>
            <div class="video-card-body">
              <div class="video-card-thumb">
                <img v-if="item.cover" :src="item.cover" alt="" />
                <div v-else class="video-card-thumb-ph">🎬</div>
                <span v-if="item.duration" class="video-card-dur">{{ fmtDuration(item.duration) }}</span>
              </div>
              <div class="video-card-info">
                <div class="ptitle">{{ item.title }}</div>
                <div v-if="item.excerpt" class="pexc">{{ item.excerpt }}</div>
                <div v-if="item.tags?.length" class="ptags">
                  <span class="tag" v-for="t in item.tags.slice(0,3)" :key="t">{{ t }}</span>
                </div>
              </div>
            </div>
            <div class="pstats" @click.stop>
              <span>👁 {{ fmtCount(item.views) }}</span>
              <span @click="toggleLike(item)" :style="{ color: item.isLiked ? 'var(--amber)' : '', cursor: 'pointer' }">
                👍 {{ fmtCount(item.likes) }}
              </span>
              <span>⏱ {{ fmtDuration(item.duration || 0) }}</span>
            </div>
          </article>

          <!-- 普通帖子类型 Feed 项 -->
          <article v-else class="pcard" @click="goFeedItem(item)">
            <div class="pmeta">
              <div class="ava a20" :style="{ background: authorBg(item.authorUsername) }">{{ item.authorName.slice(0,1).toUpperCase() }}</div>
              <span style="font-size:11px; color:var(--tx2)">{{ item.authorName }}</span>
              <div class="dot"></div>
              <span style="font-size:10.5px; color:var(--tx3)">{{ formatTime(item.createdAt) }}</span>
            </div>
            <div class="ptitle">{{ item.title }}</div>
            <div v-if="item.excerpt" class="pexc">{{ item.excerpt }}</div>
            <div v-if="item.tags?.length" class="ptags">
              <span class="tag" v-for="t in item.tags.slice(0,3)" :key="t">{{ t }}</span>
            </div>
            <div class="pstats" @click.stop>
              <span>👁 {{ fmtCount(item.views) }}</span>
              <span @click="toggleLike(item)" :style="{ color: item.isLiked ? 'var(--amber)' : '', cursor: 'pointer' }">
                👍 {{ fmtCount(item.likes) }}
              </span>
              <span>💬 {{ item.comments }}</span>
            </div>
          </article>
        </template>

        <!-- 加载更多 -->
        <div v-if="hasMore && displayItems.length" class="load-more" @click="loadMore">
          <span v-if="loading">加载中…</span>
          <span v-else>加载更多</span>
        </div>

        <!-- 没有更多 -->
        <div v-if="!hasMore && displayItems.length" class="no-more">
          已经到底了
        </div>

        <!-- 关注 Tab 空状态 -->
        <div v-if="!loading && tab === 'following' && !displayItems.length" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">👀</div>
          <div style="font-size:13px; color:var(--tx2)">关注更多用户，发现精彩内容</div>
          <div style="font-size:11.5px; color:var(--tx3); margin-top:4px">
            <span style="cursor:pointer;color:var(--amber)" @click="switchTab('recommend')">去推荐页看看</span>
          </div>
        </div>

        <!-- 话题过滤无结果 -->
        <div v-if="!loading && activeTag && !displayItems.length" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">🦫</div>
          <div style="font-size:13px; color:var(--tx2)">暂无「{{ activeTag }}」相关内容</div>
          <div style="font-size:11.5px; color:var(--tx3); margin-top:4px">
            <span style="cursor:pointer;color:var(--amber)" @click="activeTag = null; page = 1; load()">查看全部内容</span>
          </div>
        </div>

        <!-- 通用空状态 -->
        <div v-if="!loading && !activeTag && !displayItems.length && tab !== 'following'" style="text-align:center; padding:48px 0">
          <div style="font-size:32px; margin-bottom:8px">📭</div>
          <div style="font-size:13px; color:var(--tx2)">暂无内容</div>
        </div>
        </template>
      </div>
    </div>

    <!-- 右侧边栏 -->
    <div class="hside scr">
      <!-- 热门话题 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门话题</div>
        <div class="tc">
          <template v-if="trendingTags.length">
            <span v-for="t in trendingTags" :key="t.tag"
              class="tci"
              :class="{ 'tci-active': activeTag === t.tag }"
              @click="toggleTag(t.tag)">
              {{ t.tag }}
            </span>
          </template>
          <div v-else style="font-size:11px;color:var(--tx3);padding:8px 0">加载中…</div>
        </div>
      </div>

      <!-- 热门帖子 Top 7 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">热门帖子 Top 7</div>
        <template v-if="hotTopics.length">
          <div v-for="(p, i) in hotTopics" :key="p.id" class="hot-row"
            @click="router.push({ name: 'post', params: { id: p.id } })">
            <span class="hot-n">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="hot-t">{{ p.title }}</span>
          </div>
        </template>
        <div v-else style="font-size:11px;color:var(--tx3);padding:8px 0">加载中…</div>
      </div>

      <!-- 平台公告 -->
      <div style="margin-bottom:18px">
        <div class="sec-lbl">平台公告</div>
        <div style="background:var(--ad);border:.5px solid var(--amber);border-radius:8px;padding:10px">
          <div style="font-size:10.5px;color:var(--al);font-weight:500;margin-bottom:3px">🎉 {{ siteAnnouncement?.title || '笔记 AI 助手全面升级' }}</div>
          <div style="font-size:10.5px;color:var(--tx2);line-height:1.6">{{ siteAnnouncement?.content || '支持收起展开 · 幽灵文本预测 · 场景路由' }}</div>
        </div>
      </div>

      <!-- 社区共建反馈 -->
      <div class="feedback-box">
        <div style="font-size:12px;font-weight:500;color:var(--al);margin-bottom:6px">💡 社区共建</div>
        <div style="font-size:11px;color:var(--tx2);line-height:1.6;margin-bottom:8px">
          你的建议将推动社区进步！被采纳的建议将投入开发
        </div>
        <textarea class="fi" v-model="feedbackText" placeholder="描述你的建议或发现的问题..." style="height:64px;font-size:11px;resize:none" :disabled="feedbackSubmitting"></textarea>
        <div style="display:flex;gap:5px;margin-top:6px;align-items:center">
          <select class="fi" v-model="feedbackCategory" style="width:auto;font-size:10px;padding:3px 6px" :disabled="feedbackSubmitting">
            <option value="feature">功能建议</option>
            <option value="bug">Bug 反馈</option>
            <option value="ux">体验优化</option>
            <option value="other">其他</option>
          </select>
          <button class="btn btn-p btn-xs" @click="submitFeedback" style="margin-left:auto" :disabled="feedbackSubmitting || !feedbackText.trim()">
            {{ feedbackSubmitting ? '提交中...' : '提交反馈' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 话题胶囊激活状态 */
.tci-active {
  background: var(--amber) !important;
  color: #000 !important;
  border-color: var(--amber) !important;
  font-weight: 600;
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.3);
}
.tci {
  cursor: pointer;
  transition: all 0.2s ease;
  user-select: none;
}
.tci:hover:not(.tci-active) {
  border-color: var(--amber);
  color: var(--amber);
  background: rgba(245, 158, 11, 0.08);
}
/* 当前过滤话题提示栏 */
.active-tag-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: rgba(245, 158, 11, 0.06);
  border: 1px solid rgba(245, 158, 11, 0.15);
  border-radius: 8px;
  margin-bottom: 8px;
}
.active-tag-label {
  font-size: 12px;
  color: var(--tx3);
}
.active-tag-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--amber);
}
.active-tag-clear {
  margin-left: auto;
  font-size: 11px;
  color: var(--tx3);
  background: none;
  border: 1px solid var(--s3);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
  transition: all 0.2s;
}
.active-tag-clear:hover {
  color: var(--amber);
  border-color: var(--amber);
}
/* Tab 切换过渡动画 */
.flist {
  transition: opacity 0.15s ease;
}
/* 加载更多 */
.load-more {
  text-align: center;
  padding: 16px 0;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  transition: color 0.2s;
}
.load-more:hover {
  color: var(--amber);
}
.no-more {
  text-align: center;
  padding: 16px 0;
  font-size: 11px;
  color: var(--tx3);
}
/* 视频卡片样式 */
.video-pcard {
  cursor: pointer;
}
.video-card-body {
  display: flex;
  gap: 14px;
  margin: 8px 0;
}
.video-card-thumb {
  position: relative;
  width: 180px;
  min-width: 180px;
  aspect-ratio: 16/9;
  border-radius: 10px;
  overflow: hidden;
  background: var(--s2);
  flex-shrink: 0;
}
.video-card-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.video-card-thumb-ph {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  opacity: .5;
}
.video-card-dur {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0,0,0,.82);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 10px;
  color: #fff;
}
.video-card-info {
  flex: 1;
  min-width: 0;
}
</style>
