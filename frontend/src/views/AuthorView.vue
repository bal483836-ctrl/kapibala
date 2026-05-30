<!-- 中文：作者公开主页视图。展示某位用户的资料、作品聚合（帖子/笔记/视频/Idea）与关注按钮。 -->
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

function tagTone(idx: string | number) {
  return `tag-tone-${Number(idx) % 3}`
}

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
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
                {{ followPending ? '...' : (user.isFollowing ? '已关注' : '关注') }}
              </button>
            </template>
            <!-- 自己主页：编辑资料按钮 -->
            <template v-else>
              <button class="btn btn-g btn-sm" @click="router.push('/settings')">编辑资料</button>
            </template>
          </div>
        </div>

        <!-- 简介 & 标签 -->
        <div v-if="user.bio" class="profile-bio">{{ user.bio }}</div>
        
        <div class="profile-meta-row">
          <span v-if="user.location">📍 {{ user.location }}</span>
          <span v-if="user.website">🔗 <a :href="user.website" target="_blank" class="link">{{ user.website.replace(/^https?:\/\//, '') }}</a></span>
          <span v-if="user.github">🐙 <a :href="'https://github.com/' + user.github" target="_blank" class="link">@{{ user.github }}</a></span>
        </div>

        <div v-if="user.tags && user.tags.length" class="profile-tags">
          <span v-for="(tag, idx) in user.tags" :key="tag" class="tag-pill" :class="tagTone(idx)">
            {{ tag }}
          </span>
        </div>

        <!-- 统计数据 -->
        <div class="profile-stat-row">
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum(user.followers || 0) }}</span>
            <span class="profile-stat-label">粉丝</span>
          </div>
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum(user.following || 0) }}</span>
            <span class="profile-stat-label">关注</span>
          </div>
          <div class="profile-stat-item">
            <span class="profile-stat-value">{{ formatNum((posts.length + ideas.length + videos.length)) }}</span>
            <span class="profile-stat-label">已发布</span>
          </div>
        </div>

        <!-- 内容标签页 -->
        <div class="profile-tabs">
          <button v-for="tab in [
            { id: 'posts', label: '文章', count: posts.length },
            { id: 'ideas', label: 'Idea', count: ideas.length },
            { id: 'videos', label: '视频', count: videos.length },
          ]" :key="tab.id"
            class="profile-tab"
            :class="{ on: activeTab === tab.id }"
            @click="activeTab = tab.id as ContentTab">
            {{ tab.label }}
            <span class="au-tab-count" style="font-size:10px; opacity:0.6; margin-left:2px">{{ tab.count }}</span>
          </button>
        </div>

        <!-- 内容列表 -->
        <div class="profile-card-list">
          <!-- 加载中 -->
          <div v-if="contentsLoading" class="au-loading" style="padding:40px; text-align:center; color:var(--tx3); font-size:12px">加载中...</div>

          <!-- 列表渲染 -->
          <template v-else>
            <div v-for="item in visibleItems" :key="item.id" class="profile-card" @click="navigateTo(item.refUrl)">
              <div class="profile-post-row">
                <div class="profile-post-main">
                  <div class="profile-post-title">
                    <span v-if="activeTab === 'ideas'">💡 </span>
                    {{ item.title }}
                  </div>
                  <div class="profile-post-excerpt">{{ item.excerpt || item.tagline || item.description }}</div>
                  <div class="profile-post-meta">
                    <span v-if="item.category" class="tag-pill tag-tone-1" style="padding:1px 6px; margin-right:8px">{{ item.category }}</span>
                    <span>👁 {{ formatNum(item.viewsCount || 0) }}</span>
                    <span style="margin-left:10px">👍 {{ formatNum(item.likesCount || 0) }}</span>
                    <span class="profile-post-time" style="margin-left:auto">{{ formatDate(item.publishedAt || item.createdAt) }}</span>
                  </div>
                </div>
                <div v-if="item.cover" class="profile-post-cover">
                  <img :src="item.cover" alt="cover" />
                  <span v-if="activeTab === 'videos'" class="au-video-dur" style="position:absolute; bottom:4px; right:4px; background:rgba(0,0,0,0.6); color:#fff; font-size:10px; padding:1px 4px; border-radius:3px">
                    {{ formatDuration(item.duration || 0) }}
                  </span>
                </div>
              </div>
            </div>
            
            <div v-if="!visibleItems.length" class="au-empty" style="padding:60px; text-align:center; color:var(--tx3); font-size:12px">
              暂无已发布的{{ activeTab === 'posts' ? '文章' : (activeTab === 'ideas' ? 'Idea' : '视频') }}
            </div>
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
  display: flex;
  gap: 12px;
}

.profile-post-main {
  flex: 1;
  min-width: 0;
}

.profile-post-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--tx);
  margin-bottom: 4px;
}

.profile-post-excerpt {
  font-size: 11.5px;
  color: var(--tx3);
  line-height: 1.5;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.profile-post-meta {
  display: flex;
  align-items: center;
  font-size: 10px;
  color: var(--tx4);
}

.profile-post-cover {
  width: 80px;
  height: 56px;
  border-radius: 6px;
  overflow: hidden;
  flex-shrink: 0;
  position: relative;
}

.profile-post-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* ── Skeleton ── */
.author-skeleton {
  padding: 20px;
}
.skel-cover { height: 160px; background: var(--s3); border-radius: 12px; margin-bottom: 20px; }
.skel-body { display: flex; gap: 16px; }
.skel-ava { width: 72px; height: 72px; border-radius: 50%; background: var(--s3); }
.skel-lines { flex: 1; display: flex; flex-direction: column; gap: 10px; padding-top: 10px; }
.skel-line { height: 12px; background: var(--s3); border-radius: 4px; }
.w60 { width: 60%; }
.w40 { width: 40%; }
</style>
