<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()
const inbox = useInboxStore()

const pubMenuOpen = ref(false)
const avatarMenuOpen = ref(false)

function navIs(name: string): boolean {
  if (name === 'home') return route.name === 'home'
  if (name === 'space') return route.name === 'space'
  if (name === 'notes') return route.name === 'notes'
  if (name === 'plaza') return route.name === 'plaza' || route.name === 'post' || route.name === 'author'
  if (name === 'tools') return route.name === 'tools'
  if (name === 'learn') return route.name === 'learn'
  if (name === 'video') return route.name === 'video'
  return false
}

function go(name: string) {
  router.push({ name })
}

const unreadCount = computed(() => inbox.totalUnread)
const unreadNotificationCount = computed(() => inbox.unreadNotificationCount)
const unreadDmCount = computed(() => inbox.unreadDmCount)

function togglePub() { pubMenuOpen.value = !pubMenuOpen.value }
function publishAs(kind: Parameters<typeof ui.openPublish>[0]) {
  pubMenuOpen.value = false
  if (!auth.isLoggedIn) { ui.openLogin(); return }
  ui.openPublish(kind)
}
function openAvatar() { avatarMenuOpen.value = !avatarMenuOpen.value }
function goProfile(tab: string) {
  avatarMenuOpen.value = false
  router.push({ name: 'profile', params: { tab } })
}
async function openInbox(tab: 'notif' | 'dm' = 'notif') {
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  await inbox.hydrate()
  inbox.ensureActive(tab)
  ui.openMsgDrawer(tab)
}

function onLogout() {
  avatarMenuOpen.value = false
  inbox.reset()
  auth.logout()
  router.push({ name: 'home' })
}

function initials(text?: string) {
  if (!text) return 'K'
  return text.trim().slice(0, 1).toUpperCase()
}

// 搜索框
const searchMode = ref<'kw' | 'ai'>('kw')
const searchInput = ref('')
const searchFocused = ref(false)

function onSearchFocus() {
  searchFocused.value = true
}

function onSearchBlur() {
  setTimeout(() => { searchFocused.value = false }, 150)
}

function doNavSearch() {
  const q = searchInput.value.trim()
  router.push({ name: 'search', query: { q: q || undefined, mode: searchMode.value } })
  searchFocused.value = false
}

function onSearchKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    doNavSearch()
  }
  if (e.key === 'Escape') {
    searchFocused.value = false
    ;(e.target as HTMLElement).blur()
  }
}
</script>

<template>
  <nav>
    <!-- Logo -->
    <div class="logo" @click="go('home')">
      <div style="font-size:22px">🦫</div>
      <div>
        <div class="logo-text">kapibala</div>
        <div class="logo-sub">社区</div>
      </div>
    </div>

    <!-- 导航链接（对齐原型顺序）-->
    <button class="nl" :class="{ on: navIs('home') }" @click="go('home')">首页</button>
    <button class="nl" :class="{ on: navIs('space') }" @click="go('space')">个人空间</button>
    <button class="nl" :class="{ on: navIs('notes') }" @click="router.push({ name: auth.isLoggedIn ? 'notes' : 'home' })">笔记</button>
    <button class="nl" :class="{ on: navIs('plaza') }" @click="go('plaza')">广场</button>
    <button class="nl" :class="{ on: navIs('tools') }" @click="go('tools')">AI工具</button>
    <button class="nl" :class="{ on: navIs('learn') }" @click="go('learn')">学习树</button>
    <button class="nl" :class="{ on: navIs('video') }" @click="go('video')">视频</button>

    <div class="nav-r">
      <!-- 搜索框（可直接输入，Enter 跳转搜索页）-->
      <div class="nsearch" :class="{ focused: searchFocused }">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:var(--tx3)">
          <circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.2"/>
          <line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <input
          v-model="searchInput"
          class="nsearch-inp"
          placeholder="搜索..."
          @focus="onSearchFocus"
          @blur="onSearchBlur"
          @keydown="onSearchKeydown"
        />
        <div class="smtog" @click.stop>
          <button class="smb" :class="{ on: searchMode === 'kw' }" @click="searchMode = 'kw'">关键词</button>
          <button class="smb" :class="{ on: searchMode === 'ai' }" @click="searchMode = 'ai'">AI</button>
        </div>
      </div>

      <!-- 发布按钮（对齐原型）-->
      <div class="pub-wrap">
        <button class="pub-btn" @click="togglePub">＋ 发布 ▾</button>
        <div class="pmenu" :class="{ open: pubMenuOpen }">
          <div class="pmi" @click="publishAs('article')">📝 写文章</div>
          <div class="pmi" @click="publishAs('video')">🎬 发布视频</div>
          <div class="pmi" @click="publishAs('model')">🤖 上传模型</div>
          <div class="pmi" @click="publishAs('dataset')">📦 上传数据集</div>
          <div class="pmi" @click="publishAs('tool')">🛠 提交工具</div>
          <div class="pmi" @click="publishAs('skill')">✨ 发布 Skill</div>
          <div class="pmi" @click="publishAs('mcp')">🔌 发布 MCP</div>
        </div>
      </div>

      <!-- 通知铃铛 -->
      <div class="ibt" @click="openInbox('notif')">
        🔔
        <div v-if="unreadCount > 0" class="ndot"></div>
      </div>

      <!-- 登录/头像 -->
      <template v-if="auth.isLoggedIn">
        <div class="avb" @click="openAvatar">{{ initials(auth.user?.nickname) }}</div>
        <div class="pmenu" :class="{ open: avatarMenuOpen }" style="right:8px; top:44px">
          <div class="pmi" @click="goProfile('overview')">🏠 个人中心</div>
          <div class="pmi" @click="goProfile('creation')">✨ 创作中心</div>
          <div class="pmi" @click="goProfile('wallet')">💰 钱包</div>
          <div class="pmi" @click="goProfile('settings')">⚙️ 设置</div>
          <div class="pmi" @click="onLogout" style="color:var(--red)">🚪 退出登录</div>
        </div>
      </template>
      <template v-else>
        <button id="nav-login-btn" class="btn btn-p btn-sm" style="height:28px;padding:0 12px;font-size:12px" @click="ui.openLogin()">登录</button>
      </template>
    </div>
  </nav>
</template>
