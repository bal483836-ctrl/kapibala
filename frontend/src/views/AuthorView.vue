<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'
import { UserApi } from '@/api/endpoints'
import { trackEvent } from '@/lib/track'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()
const inbox = useInboxStore()

type ContentTab = 'posts' | 'ideas' | 'videos'
const activeTab = ref<ContentTab>('posts')

const authorId = computed(() => route.params.id as string)
const isOwnProfile = computed(() => auth.user?.id === authorId.value)

// ── 用户信息 ──
const user = ref<any>(null)
const loading = ref(true)
const followPending = ref(false)
const dmPending = ref(false)

// ── 内容数据 ──
const posts = ref<any[]>([])
const ideas = ref<any[]>([])
const videos = ref<any[]>([])
const contentsLoading = ref(true)

const visibleItems = computed(() => {
  if (activeTab.value === 'posts') return posts.value
  if (activeTab.value === 'ideas') return ideas.value
  return videos.value
})

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

function formatNum(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

function formatDate(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function loadProfile() {
  loading.value = true
  try {
    user.value = await UserApi.profile(authorId.value)
    if (!isOwnProfile.value) {
      trackEvent('social.profile.viewed', { profileId: authorId.value, profileName: user.value?.name || user.value?.nickname })
    }
  } catch (e: any) {
    if (e?.response?.status === 404) {
      ui.toast('用户不存在', 'warning')
      router.replace('/')
    }
  } finally {
    loading.value = false
  }
}

async function loadContents() {
  contentsLoading.value = true
  try {
    const data = await UserApi.publicContents(authorId.value)
    posts.value = data.posts || []
    ideas.value = data.ideas || []
    videos.value = data.videos || []
  } catch {
    // silent
  } finally {
    contentsLoading.value = false
  }
}

async function toggleFollow() {
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (isOwnProfile.value) return
  followPending.value = true
  try {
    const res = await UserApi.follow(authorId.value)
    if (user.value) {
      user.value.isFollowing = res.following
      user.value.followers = (user.value.followers || 0) + (res.following ? 1 : -1)
    }
  } catch (e: any) {
    ui.toast(e?.response?.data?.message || '操作失败', 'warning')
  } finally {
    followPending.value = false
  }
}

async function openDm() {
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  if (isOwnProfile.value) return
  if (!user.value?.id) {
    ui.toast('当前用户暂不支持私信', 'warning')
    return
  }
  dmPending.value = true
  try {
    await inbox.openDmThread({
      peerId: user.value.id,
      actorName: user.value.nickname || user.value.name || user.value.username || '用户',
      actorAvatar: user.value.avatar || null,
      subtitle: user.value.username ? `@${user.value.username}` : '',
      actorSubtitle: user.value.bio || `${user.value.nickname || user.value.username || '用户'} · 创作者`,
      avatarColor: user.value.avatarColor || undefined
    })
    ui.openMsgDrawer('dm')
  } catch (error: any) {
    ui.toast(error?.message || '私信入口打开失败', 'warning')
  } finally {
    dmPending.value = false
  }
}

function navigateTo(refUrl: string) {
  router.push(refUrl)
}

const avatarLabel = computed(() => {
  const name = user.value?.nickname || user.value?.name || user.value?.username || '?'
  return name[0].toUpperCase()
})

const avatarStyle = computed(() => {
  if (user.value?.avatarColor) return { background: user.value.avatarColor }
  return { background: 'linear-gradient(135deg,var(--primary),#c46a2a)' }
})

const coverStyle = computed(() => {
  if (user.value?.coverImage) {
    const v = user.value.coverImage
    if (v.startsWith('gradient:')) return { background: v.slice(9) }
    return { backgroundImage: `url(${v})`, backgroundSize: 'cover', backgroundPosition: 'center' }
  }
  return { background: 'linear-gradient(135deg,#1a1200,#2a1c00,#1a0e1a)' }
})

onMounted(async () => {
  await Promise.all([loadProfile(), loadContents()])
})

watch(() => route.params.id, async () => {
  posts.value = []
  ideas.value = []
  videos.value = []
  await Promise.all([loadProfile(), loadContents()])
})
</script>

<template>
  <div class="author-page">
    <!-- 加载中骨架 -->
    <div v-if="loading" class="author-skeleton">
      <div class="skel-cover"></div>
      <div class="skel-body">
        <div class="skel-ava"></div>
        <div class="skel-lines">
          <div class="skel-line w60"></div>
          <div class="skel-line w40"></div>
        </div>
      </div>
    </div>

    <template v-else-if="user">
      <!-- ── 封面 + 头像区 ── -->
      <div class="au-cover" :style="coverStyle"></div>

      <div class="au-main">
        <!-- 用户信息头部 -->
        <div class="au-head">
          <div class="au-ava-wrap">
            <div class="au-ava" :style="avatarStyle">
              <img v-if="user.avatar" :src="user.avatar" class="au-ava-img" :alt="user.nickname" />
              <span v-else>{{ avatarLabel }}</span>
            </div>
          </div>

          <div class="au-info">
            <div class="au-name-row">
              <h1 class="au-name">{{ user.nickname || user.name || user.username }}</h1>
              <span v-if="user.username" class="au-handle">@{{ user.username }}</span>
            </div>
            <p v-if="user.bio" class="au-bio">{{ user.bio }}</p>
            <div class="au-tags" v-if="user.tags?.length">
              <span v-for="tag in user.tags.slice(0,5)" :key="tag" class="au-tag">{{ tag }}</span>
            </div>
            <div class="au-meta-row">
              <span v-if="user.location">📍 {{ user.location }}</span>
              <a v-if="user.website" :href="user.website" target="_blank" rel="noopener noreferrer" class="au-link">🔗 {{ user.website }}</a>
              <a v-if="user.github" :href="user.github" target="_blank" rel="noopener noreferrer" class="au-link">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/></svg>
                GitHub
              </a>
            </div>
          </div>

          <!-- 操作按钮区域 -->
          <div class="au-actions">
            <!-- 他人主页：显示私信 + 关注按钮并排 -->
            <template v-if="!isOwnProfile">
              <button class="au-dm-btn" :disabled="dmPending" @click="openDm">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                {{ dmPending ? '...' : '私信' }}
              </button>
              <button class="au-follow-btn"
                :class="{ 'following': user.isFollowing }"
                :disabled="followPending"
                @click="toggleFollow">
                {{ followPending ? '...' : (user.isFollowing ? '已关注' : '+ 关注') }}
              </button>
            </template>
            <!-- 自己的主页：显示编辑资料按钮 -->
            <button v-else class="au-follow-btn au-edit-btn" @click="router.push('/profile')">
              编辑资料
            </button>
          </div>
        </div>

        <!-- 统计数据 -->
        <div class="au-stats">
          <div class="au-stat">
            <span class="au-stat-num">{{ formatNum(user.postsCount || 0) }}</span>
            <span class="au-stat-lbl">内容</span>
          </div>
          <div class="au-stat-divider"></div>
          <div class="au-stat">
            <span class="au-stat-num">{{ formatNum(user.followers || 0) }}</span>
            <span class="au-stat-lbl">粉丝</span>
          </div>
          <div class="au-stat-divider"></div>
          <div class="au-stat">
            <span class="au-stat-num">{{ formatNum(user.following || 0) }}</span>
            <span class="au-stat-lbl">关注</span>
          </div>
          <div class="au-stat-divider"></div>
          <div class="au-stat">
            <span class="au-stat-num">{{ formatNum((posts.length + ideas.length + videos.length)) }}</span>
            <span class="au-stat-lbl">已发布</span>
          </div>
        </div>

        <!-- 内容标签页 -->
        <div class="au-tabs">
          <button v-for="tab in [
            { id: 'posts', label: '文章', count: posts.length },
            { id: 'ideas', label: 'Idea', count: ideas.length },
            { id: 'videos', label: '视频', count: videos.length },
          ]" :key="tab.id"
            class="au-tab"
            :class="{ on: activeTab === tab.id }"
            @click="activeTab = tab.id as ContentTab">
            {{ tab.label }}
            <span class="au-tab-count">{{ tab.count }}</span>
          </button>
        </div>

        <!-- 内容列表 -->
        <div class="au-content">
          <!-- 加载中 -->
          <div v-if="contentsLoading" class="au-loading">加载中...</div>

          <!-- 文章列表 -->
          <template v-else-if="activeTab === 'posts'">
            <div v-for="post in posts" :key="post.id" class="au-card" @click="navigateTo(post.refUrl)">
              <img v-if="post.cover" :src="post.cover" class="au-card-cover" :alt="post.title" />
              <div class="au-card-body">
                <div class="au-card-title">{{ post.title }}</div>
                <div v-if="post.excerpt" class="au-card-excerpt">{{ post.excerpt }}</div>
                <div class="au-card-meta">
                  <span v-if="post.category" class="au-card-tag">{{ post.category }}</span>
                  <span>👁 {{ formatNum(post.viewsCount || 0) }}</span>
                  <span>👍 {{ formatNum(post.likesCount || 0) }}</span>
                  <span>💬 {{ formatNum(post.commentsCount || 0) }}</span>
                  <span class="au-card-time">{{ formatDate(post.publishedAt || post.createdAt) }}</span>
                </div>
              </div>
            </div>
            <div v-if="!posts.length" class="au-empty">暂无已发布的文章</div>
          </template>

          <!-- Idea 列表 -->
          <template v-else-if="activeTab === 'ideas'">
            <div v-for="idea in ideas" :key="idea.id" class="au-card" @click="navigateTo(idea.refUrl)">
              <img v-if="idea.cover" :src="idea.cover" class="au-card-cover" :alt="idea.title" />
              <div v-else-if="idea.icon" class="au-card-cover au-card-icon-cover">{{ idea.icon }}</div>
              <div class="au-card-body">
                <div class="au-card-title">💡 {{ idea.title }}</div>
                <div v-if="idea.tagline" class="au-card-excerpt">{{ idea.tagline }}</div>
                <div class="au-card-meta">
                  <span v-if="idea.category" class="au-card-tag">{{ idea.category }}</span>
                  <span>👁 {{ formatNum(idea.viewsCount || 0) }}</span>
                  <span>👍 {{ formatNum(idea.likesCount || 0) }}</span>
                  <span class="au-card-time">{{ formatDate(idea.publishedAt || idea.createdAt) }}</span>
                </div>
              </div>
            </div>
            <div v-if="!ideas.length" class="au-empty">暂无已发布的 Idea</div>
          </template>

          <!-- 视频列表 -->
          <template v-else>
            <div v-for="video in videos" :key="video.id" class="au-card au-card-video" @click="navigateTo(video.refUrl)">
              <div class="au-video-thumb">
                <img :src="video.cover" class="au-card-cover" :alt="video.title" />
                <span class="au-video-dur">{{ formatDuration(video.duration || 0) }}</span>
              </div>
              <div class="au-card-body">
                <div class="au-card-title">{{ video.title }}</div>
                <div v-if="video.description" class="au-card-excerpt">{{ video.description }}</div>
                <div class="au-card-meta">
                  <span>👁 {{ formatNum(video.viewsCount || 0) }}</span>
                  <span>👍 {{ formatNum(video.likesCount || 0) }}</span>
                  <span class="au-card-time">{{ formatDate(video.publishedAt || video.createdAt) }}</span>
                </div>
              </div>
            </div>
            <div v-if="!videos.length" class="au-empty">暂无已发布的视频</div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.author-page {
  max-width: 780px;
  margin: 0 auto;
  padding-bottom: 40px;
}

/* ── Cover ── */
.au-cover {
  height: 180px;
  border-radius: 0 0 14px 14px;
  flex-shrink: 0;
}

/* ── Main wrapper ── */
.au-main {
  padding: 0 20px;
}

/* ── Head ── */
.au-head {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-top: -44px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.au-ava-wrap {
  flex-shrink: 0;
  position: relative;
  z-index: 2;
}

.au-ava {
  width: 88px;
  height: 88px;
  border-radius: 50%;
  border: 3px solid var(--bg);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  font-weight: 700;
  color: #fff;
  overflow: hidden;
  flex-shrink: 0;
}

.au-ava-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
}

.au-info {
  flex: 1;
  min-width: 0;
  padding-top: 52px;
}

.au-name-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.au-name {
  font-size: 20px;
  font-weight: 700;
  color: var(--tx);
  margin: 0;
  line-height: 1.3;
}

.au-handle {
  font-size: 12px;
  color: var(--tx3);
}

.au-bio {
  font-size: 13px;
  color: var(--tx2);
  margin: 6px 0 8px;
  line-height: 1.55;
  max-width: 480px;
}

.au-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.au-tag {
  font-size: 10.5px;
  padding: 2px 8px;
  background: rgba(212, 132, 74, 0.12);
  color: var(--primary, #e67e22);
  border-radius: 10px;
  font-weight: 500;
}

.au-meta-row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--tx3);
  align-items: center;
}

.au-link {
  color: var(--tx3);
  text-decoration: none;
  display: flex;
  align-items: center;
  gap: 3px;
  transition: color 0.15s;
}

.au-link:hover { color: var(--primary, #e67e22); }

/* ── Actions (关注 + 私信按钮并排) ── */
.au-actions {
  padding-top: 52px;
  flex-shrink: 0;
  display: flex;
  gap: 10px;
  align-items: center;
}

.au-follow-btn {
  padding: 8px 20px;
  border-radius: 20px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1.5px solid var(--primary, #e67e22);
  background: var(--primary, #e67e22);
  color: #fff;
  transition: all 0.15s;
  white-space: nowrap;
}

.au-follow-btn:hover:not(:disabled) { filter: brightness(1.1); }
.au-follow-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.au-follow-btn.following {
  background: transparent;
  color: var(--tx2);
  border-color: var(--bd);
}
.au-follow-btn.following:hover:not(:disabled) {
  border-color: var(--red, #e74c3c);
  color: var(--red, #e74c3c);
}

.au-dm-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 18px;
  border-radius: 20px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1.5px solid var(--bd);
  background: transparent;
  color: var(--tx2);
  transition: all 0.15s;
  white-space: nowrap;
}

.au-dm-btn:hover:not(:disabled) {
  border-color: var(--primary, #e67e22);
  color: var(--primary, #e67e22);
  background: rgba(212, 132, 74, 0.06);
}

.au-dm-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.au-edit-btn {
  background: transparent;
  color: var(--tx2);
  border-color: var(--bd);
}
.au-edit-btn:hover:not(:disabled) {
  background: var(--bg2, #f5f5f5);
  color: var(--tx);
}

/* ── Stats ── */
.au-stats {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 12px 0;
  border-top: 0.5px solid var(--bd);
  border-bottom: 0.5px solid var(--bd);
  margin-bottom: 0;
}

.au-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
}

.au-stat-num {
  font-size: 17px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.3;
}

.au-stat-lbl {
  font-size: 10.5px;
  color: var(--tx3);
  margin-top: 1px;
}

.au-stat-divider {
  width: 0.5px;
  height: 28px;
  background: var(--bd);
}

/* ── Tabs ── */
.au-tabs {
  display: flex;
  gap: 0;
  border-bottom: 0.5px solid var(--bd);
  margin-bottom: 16px;
}

.au-tab {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 12px 18px;
  font-size: 13px;
  color: var(--tx2);
  cursor: pointer;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  transition: all 0.15s;
  font-weight: 500;
}

.au-tab:hover { color: var(--tx); }
.au-tab.on { color: var(--primary, #e67e22); border-bottom-color: var(--primary, #e67e22); }

.au-tab-count {
  font-size: 10px;
  background: var(--bg2, #f0f0f0);
  color: var(--tx3);
  border-radius: 10px;
  padding: 1px 6px;
  font-weight: 400;
}

.au-tab.on .au-tab-count {
  background: rgba(212, 132, 74, 0.12);
  color: var(--primary, #e67e22);
}

/* ── Content Cards ── */
.au-content {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.au-card {
  display: flex;
  gap: 14px;
  background: var(--s1, var(--bg));
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 14px;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.au-card:hover {
  border-color: var(--bd2, #ccc);
  box-shadow: 0 2px 12px rgba(0,0,0,.06);
}

.au-card-cover {
  width: 120px;
  height: 80px;
  object-fit: cover;
  border-radius: 7px;
  flex-shrink: 0;
  background: var(--bg2, #eee);
}

.au-card-icon-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  background: var(--bg2, #f5f5f5);
}

.au-card-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.au-card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tx);
  line-height: 1.45;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.au-card-excerpt {
  font-size: 12px;
  color: var(--tx3);
  line-height: 1.5;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.au-card-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--tx3);
  margin-top: auto;
  flex-wrap: wrap;
}

.au-card-tag {
  font-size: 10px;
  padding: 1px 7px;
  background: rgba(212, 132, 74, 0.1);
  color: var(--primary, #e67e22);
  border-radius: 4px;
  font-weight: 500;
}

.au-card-time {
  margin-left: auto;
  white-space: nowrap;
}

/* ── Video card variant ── */
.au-card-video .au-card-cover {
  width: 140px;
  height: 90px;
}

.au-video-thumb {
  position: relative;
  flex-shrink: 0;
}

.au-video-dur {
  position: absolute;
  bottom: 5px;
  right: 5px;
  background: rgba(0,0,0,.65);
  color: #fff;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  font-weight: 500;
}

/* ── States ── */
.au-empty {
  text-align: center;
  padding: 48px 0;
  font-size: 13px;
  color: var(--tx3);
}

.au-loading {
  text-align: center;
  padding: 48px 0;
  font-size: 13px;
  color: var(--tx3);
}

/* ── Skeleton ── */
.author-skeleton { animation: pulse 1.5s ease-in-out infinite; }
.skel-cover { height: 180px; border-radius: 0 0 14px 14px; background: var(--bd); }
.skel-body { padding: 0 20px; display: flex; gap: 16px; margin-top: -44px; }
.skel-ava { width: 88px; height: 88px; border-radius: 50%; background: var(--bd); flex-shrink: 0; border: 3px solid var(--bg); }
.skel-lines { padding-top: 52px; flex: 1; display: flex; flex-direction: column; gap: 8px; }
.skel-line { height: 14px; border-radius: 7px; background: var(--bd); }
.w60 { width: 60%; }
.w40 { width: 40%; }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

@media (max-width: 600px) {
  .au-cover { height: 130px; }
  .au-card-cover { width: 90px; height: 62px; }
  .au-card-video .au-card-cover { width: 100px; height: 68px; }
  .au-head { flex-wrap: wrap; }
  .au-actions { padding-top: 0; }
  .au-info { padding-top: 48px; }
  .au-name { font-size: 17px; }
}
</style>
