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
  if (name === 'plaza') return route.name === 'plaza' || route.name === 'post' || route.name === 'author'
  if (name === 'tools') return route.name === 'tools'
  if (name === 'video') return route.name === 'video'
  if (name === 'learn') return route.name === 'learn'
  if (name === 'notes') return route.name === 'notes' || route.name === 'space'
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
</script>

<template>
  <nav>
    <div class="logo" @click="go('home')">
      <span style="font-size:20px">🦫</span>
      <div>
        <div class="logo-text">kapibala</div>
        <div class="logo-sub">COMMUNITY</div>
      </div>
    </div>

    <button class="nl" :class="{ on: navIs('home') }" @click="go('home')">首页</button>
    <button class="nl" :class="{ on: navIs('plaza') }" @click="go('plaza')">广场</button>
    <button class="nl" :class="{ on: navIs('tools') }" @click="go('tools')">工具</button>
    <button class="nl" :class="{ on: navIs('video') }" @click="go('video')">视频</button>
    <button class="nl" :class="{ on: navIs('learn') }" @click="go('learn')">学习</button>
    <button class="nl" :class="{ on: navIs('notes') }" @click="router.push({ name: auth.isLoggedIn ? 'notes' : 'home' })">笔记</button>

    <div class="nav-r">
      <div class="nsearch" @click="ui.openSearch()">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.3-4.3" />
        </svg>
        <span>搜索 / Ctrl + K</span>
      </div>

      <div class="pub-wrap">
        <button class="pub-btn" @click="togglePub">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>发布</span>
        </button>
        <div class="pmenu" :class="{ open: pubMenuOpen }">
          <div class="pmi" @click="publishAs('article')">📝 文章</div>
          <div class="pmi" @click="publishAs('video')">🎬 视频</div>
          <div class="pmi" @click="publishAs('model')">🤖 模型</div>
          <div class="pmi" @click="publishAs('dataset')">📦 数据集</div>
          <div class="pmi" @click="publishAs('tool')">🛠 工具</div>
          <div class="pmi" @click="publishAs('skill')">✨ Skill</div>
          <div class="pmi" @click="publishAs('mcp')">🔌 MCP Server</div>
        </div>
      </div>

      <button class="ibt" @click="openInbox('notif')" aria-label="通知">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M18 16v-5a6 6 0 10-12 0v5l-2 2h16z" />
          <path d="M10 20a2 2 0 004 0" />
        </svg>
        <span v-if="unreadCount > 0" class="ndot"></span>
        <span v-if="unreadNotificationCount > 0 || unreadDmCount > 0" class="sr-only">
          通知未读 {{ unreadNotificationCount }}，私信未读 {{ unreadDmCount }}
        </span>
      </button>

      <template v-if="auth.isLoggedIn">
        <div class="avb" @click="openAvatar">{{ initials(auth.user?.nickname) }}</div>
        <div class="pmenu" :class="{ open: avatarMenuOpen }" style="right:8px; top:44px">
          <div class="pmi" @click="goProfile('overview')">🏠 个人中心</div>
          <div class="pmi" @click="goProfile('creation')">✨ 创作中心</div>
          <div class="pmi" @click="goProfile('wallet')">💼 钱包</div>
          <div class="pmi" @click="goProfile('settings')">⚙️ 设置</div>
          <div class="pmi" @click="onLogout">🚪 退出</div>
        </div>
      </template>
      <template v-else>
        <button class="btn btn-g btn-sm" @click="ui.openLogin()">登录</button>
      </template>
    </div>
  </nav>
</template>
