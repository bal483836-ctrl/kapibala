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

type ContentTab = 'posts' | 'videos' | 'resources' | 'columns' | 'ideas'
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

function formatNum(n: number) {
  if (n >= 10000) return (n / 10000).toFixed(1) + 'w'
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k'
  return String(n)
}

function formatDate(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatJoinDate(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '加入于 2024年1月'
  return `加入于 ${d.getFullYear()}年${d.getMonth() + 1}月`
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

const visibleItems = computed(() => {
  if (activeTab.value === 'posts') return posts.value
  if (activeTab.value === 'ideas') return ideas.value
  if (activeTab.value === 'videos') return videos.value
  return []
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
  <div class="page on author-page" style="flex-direction:column; overflow-y:auto">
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
      <!-- ── 封面区（全宽通栏，与 ProfileView 一致） ── -->
      <div class="profile-cover" :style="coverStyle"></div>

      <!-- ── 主体区域 ── -->
      <div class="profile-body">
        <!-- Hero 区域：头像 + 信息 + 操作按钮 -->
        <div class="profile-hero">
          <div class="profile-avatar-wrap">
            <div class="ava a72 profile-avatar" :style="avatarStyle">
              <img v-if="user.avatar" :src="user.avatar" alt="avatar" class="avatar-img" />
              <span v-else>{{ avatarLabel }}</span>
            </div>
          </div>
          <div class="profile-hero-copy">
            <div class="profile-display-name">{{ user.nickname || user.name || user.username }}</div>
            <div class="profile-handle">@{{ user.username }} · {{ formatJoinDate(user.createdAt) }}</div>
          </div>
          <div class="profile-hero-actions">
            <!-- 他人主页：私信 + 关注按钮并排 -->
            <template v-if="!isOwnProfile">
              <button class="btn btn-g btn-sm" :disabled="dmPending" @click="openDm">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:3px">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                {{ dmPending ? '...' : '私信' }}
              </button>
              <button class="btn btn-sm"
                :class="user.isFollowing ? 'btn-g' : 'btn-p'"
                :disabled="followPending"
                @click="toggleFollow">
                {{ followPending ? '...' : (user.isFollowing ? '已关注' : '+ 关注') }}
              </button>
            </template>
            <!-- 自己的主页：编辑资料 -->
            <button v-else class="btn btn-g btn-sm" @click="router.push('/profile')">✏️ 编辑资料</button>
          </div>
        </div>

        <!-- 简介 -->
        <div v-if="user.bio" class="profile-bio">{{ user.bio }}</div>

        <!-- 元信息行 -->
        <div v-if="user.location || user.github || user.website" class="profile-meta-row">
          <span v-if="user.location">📍 {{ user.location }}</span>
          <span v-if="user.github">💻 {{ user.github }}</span>
          <span v-if="user.website">🔗 {{ user.website }}</span>
        </div>

        <!-- 标签 -->
        <div v-if="user.tags?.length" class="profile-tags">
          <span v-for="(tag, idx) in user.tags.slice(0, 5)" :key="String(tag) + idx" class="tag-pill" :class="'tag-tone-' + (Number(idx) % 3)">{{ tag }}</span>
        </div>

        <!-- 统计数据 -->
        <div class="profile-stat-row">
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum(user.postsCount || 0) }}</span>
            <span class="profile-stat-label">文章</span>
          </div>
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum(user.followers || 0) }}</span>
            <span class="profile-stat-label">粉丝</span>
          </div>
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum(user.following || 0) }}</span>
            <span class="profile-stat-label">关注</span>
          </div>
        </div>

        <!-- Tab 栏 -->
        <div class="profile-tabs">
          <button
            v-for="tab in [
              { id: 'posts', label: '帖子' },
              { id: 'videos', label: '视频' },
              { id: 'resources', label: '资源' },
              { id: 'columns', label: '专栏' },
              { id: 'ideas', label: 'Ideas' }
            ]"
            :key="tab.id"
            class="profile-tab"
            :class="{ on: activeTab === tab.id }"
            @click="activeTab = tab.id as ContentTab"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Ideas Tab 专属卡片网格 -->
        <div v-if="activeTab === 'ideas'" class="profile-idea-grid">
          <div
            v-for="item in ideas"
            :key="item.id"
            class="profile-idea-card"
            @click="navigateTo(item.refUrl)"
          >
            <div v-if="item.cover" class="profile-idea-cover">
              <img :src="item.cover" alt="cover" />
            </div>
            <div class="profile-idea-body">
              <div class="profile-idea-title">{{ item.title }}</div>
              <div v-if="item.tagline" class="profile-idea-excerpt">{{ item.tagline }}</div>
              <div class="profile-idea-meta">
                <span class="profile-idea-stat">👁 {{ formatNum(item.viewsCount || 0) }}</span>
                <span class="profile-idea-stat">👍 {{ formatNum(item.likesCount || 0) }}</span>
                <span class="profile-idea-time">{{ formatDate(item.publishedAt || item.createdAt) }}</span>
              </div>
            </div>
          </div>
          <div v-if="!ideas.length" class="profile-empty">暂无已发布的 Ideas</div>
        </div>

        <!-- 其他 Tab 通用列表 -->
        <div v-else class="profile-card-list">
          <!-- 帖子 -->
          <template v-if="activeTab === 'posts'">
            <div v-for="item in posts" :key="item.id" class="profile-card profile-post-row" @click="navigateTo(item.refUrl)">
              <div class="profile-card-title">{{ item.title }}</div>
              <div class="profile-card-meta">
                <span>👁 {{ formatNum(item.viewsCount || 0) }}</span>
                <span>👍 {{ formatNum(item.likesCount || 0) }}</span>
                <span>💬 {{ formatNum(item.commentsCount || 0) }}</span>
                <span class="profile-card-time">{{ formatDate(item.publishedAt || item.createdAt) }}</span>
              </div>
            </div>
            <div v-if="!posts.length" class="profile-empty">暂无已发布的文章</div>
          </template>

          <!-- 视频 -->
          <template v-if="activeTab === 'videos'">
            <div v-for="item in videos" :key="item.id" class="profile-card profile-post-row" @click="navigateTo(item.refUrl)">
              <div class="profile-card-title">{{ item.title }}</div>
              <div class="profile-card-meta">
                <span>👁 {{ formatNum(item.viewsCount || 0) }}</span>
                <span>👍 {{ formatNum(item.likesCount || 0) }}</span>
                <span class="profile-card-time">{{ formatDate(item.publishedAt || item.createdAt) }}</span>
              </div>
            </div>
            <div v-if="!videos.length" class="profile-empty">暂无已发布的视频</div>
          </template>

          <!-- 资源 -->
          <template v-if="activeTab === 'resources'">
            <div class="profile-empty">暂无已发布的资源</div>
          </template>

          <!-- 专栏 -->
          <template v-if="activeTab === 'columns'">
            <div class="profile-empty">暂无已发布的专栏</div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.author-page {
  width: 100%;
  max-width: 100%;
}

/* ── Cover（全宽通栏，与 ProfileView 一致） ── */
.profile-cover {
  height: 160px;
  background: linear-gradient(135deg, #1a1200, #2a1c00, #1a0e1a);
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

/* ── Body ── */
.profile-body {
  padding: 0 24px 20px;
}

/* ── Hero ── */
.profile-hero {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  margin-top: -36px;
  margin-bottom: 14px;
}

.profile-avatar-wrap {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
}

.profile-avatar {
  font-size: 28px;
  border: 3px solid var(--bg);
}

.avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 999px;
}

.profile-hero-copy {
  flex: 1;
  min-width: 0;
  padding-top: 40px;
}

.profile-display-name {
  font-size: 18px;
  font-weight: 500;
  color: var(--tx);
}

.profile-handle {
  font-size: 11.5px;
  color: var(--tx3);
  margin-top: 1px;
}

.profile-hero-actions {
  display: flex;
  gap: 7px;
  padding-top: 40px;
  flex-shrink: 0;
}

/* ── Bio ── */
.profile-bio {
  font-size: 12px;
  color: var(--tx2);
  line-height: 1.55;
  margin-bottom: 8px;
}

/* ── Meta row ── */
.profile-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 10px;
  font-size: 10.5px;
  color: var(--tx3);
}

/* ── Tags ── */
.profile-tags {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.tag-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
}

.tag-tone-0 {
  background: rgba(212, 132, 74, 0.15);
  color: var(--amber);
}

.tag-tone-1 {
  background: rgba(74, 144, 226, 0.15);
  color: #4a90e2;
}

.tag-tone-2 {
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}

/* ── Stats ── */
.profile-stat-row {
  display: flex;
  gap: 24px;
  margin-bottom: 16px;
}

.profile-stat-item {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.profile-stat-value {
  font-size: 16px;
  font-weight: 600;
  color: var(--tx);
}

.profile-stat-label {
  font-size: 10.5px;
  color: var(--tx3);
}

/* ── Tabs ── */
.profile-tabs {
  display: flex;
  border-bottom: 0.5px solid var(--bd);
  margin: 0 -24px;
  padding: 0 24px;
}

.profile-tab {
  padding: 10px 15px;
  font-size: 12.5px;
  color: var(--tx2);
  cursor: pointer;
  border: 0;
  background: transparent;
  border-bottom: 2px solid transparent;
}

.profile-tab.on {
  color: var(--al);
  border-bottom-color: var(--amber);
}

/* ── Content card list ── */
.profile-card-list {
  padding-top: 10px;
}

.profile-card {
  background: var(--s2);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 9px;
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, background 0.15s ease;
}

.profile-card:hover {
  border-color: var(--bd2);
  transform: translateY(-1px);
}

.profile-post-row {
  background: transparent;
  border: 0;
  border-bottom: 0.5px solid var(--bd);
  border-radius: 0;
  padding: 13px 0;
  margin-bottom: 0;
}

.profile-post-row:hover {
  border-color: var(--bd);
  transform: none;
  background: transparent;
}

.profile-card-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--tx);
  margin-bottom: 4px;
}

.profile-card-meta {
  display: flex;
  gap: 11px;
  font-size: 10.5px;
  color: var(--tx3);
}

.profile-card-time {
  margin-left: auto;
}

/* ── Ideas grid ── */
.profile-idea-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  padding: 12px 0;
}

.profile-idea-card {
  border-radius: 10px;
  border: 0.5px solid var(--bd);
  background: var(--bg2);
  overflow: hidden;
  cursor: pointer;
  transition: box-shadow 0.18s, transform 0.18s;
  display: flex;
  flex-direction: column;
}

.profile-idea-card:hover {
  box-shadow: 0 4px 16px rgba(0,0,0,0.10);
  transform: translateY(-2px);
}

.profile-idea-cover {
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--bg3);
}

.profile-idea-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.profile-idea-body {
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}

.profile-idea-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx1);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.profile-idea-excerpt {
  font-size: 11px;
  color: var(--tx3);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.profile-idea-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: auto;
}

.profile-idea-stat {
  font-size: 11px;
  color: var(--tx3);
}

.profile-idea-time {
  font-size: 11px;
  color: var(--tx3);
  margin-left: auto;
}

/* ── Empty state ── */
.profile-empty {
  padding: 20px 0;
  text-align: center;
  font-size: 11px;
  color: var(--tx3);
}

/* ── Skeleton ── */
.author-skeleton { animation: pulse 1.5s ease-in-out infinite; }
.skel-cover { height: 160px; background: var(--bd); }
.skel-body { padding: 0 24px; display: flex; gap: 16px; margin-top: -36px; }
.skel-ava { width: 72px; height: 72px; border-radius: 50%; background: var(--bd); flex-shrink: 0; border: 3px solid var(--bg); }
.skel-lines { padding-top: 40px; flex: 1; display: flex; flex-direction: column; gap: 8px; }
.skel-line { height: 14px; border-radius: 7px; background: var(--bd); }
.w60 { width: 60%; }
.w40 { width: 40%; }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

@media (max-width: 600px) {
  .profile-cover { height: 120px; }
  .profile-hero { flex-wrap: wrap; }
  .profile-hero-actions { padding-top: 0; }
  .profile-hero-copy { padding-top: 36px; }
  .profile-display-name { font-size: 16px; }
}
</style>
