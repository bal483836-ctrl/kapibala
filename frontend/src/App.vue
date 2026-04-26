<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import NavBar from '@/components/global/NavBar.vue'
import LoginModal from '@/components/global/LoginModal.vue'
import PublishModal from '@/components/modals/PublishModal.vue'
import MessageDrawer from '@/components/global/MessageDrawer.vue'
import NotificationPanel from '@/components/global/NotificationPanel.vue'
import SearchOverlay from '@/components/global/SearchOverlay.vue'
import ToastHost from '@/components/global/ToastHost.vue'
import DetailRouter from '@/components/modals/DetailRouter.vue'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { useUiStore } from '@/stores/ui'
import { tracker, trackEvent } from '@/lib/track'
import { useRouter } from 'vue-router'

const auth = useAuthStore()
const inbox = useInboxStore()
const ui = useUiStore()
const router = useRouter()

let socket: WebSocket | null = null
let heartbeat: number | null = null
let reconnectTimer: number | null = null
let reconnectCount = 0
const MAX_RECONNECT = 10
const BASE_RECONNECT_DELAY = 3000

function clearRealtimeTimers() {
  if (heartbeat) window.clearInterval(heartbeat)
  if (reconnectTimer) window.clearTimeout(reconnectTimer)
  heartbeat = null
  reconnectTimer = null
}

function closeRealtime() {
  clearRealtimeTimers()
  if (socket) {
    socket.close()
    socket = null
  }
}

function buildWsUrl() {
  const token = auth.accessToken || localStorage.getItem('kapibala.accessToken') || ''
  if (!token) return null

  const apiBase = import.meta.env.VITE_API_BASE || '/api'
  if (apiBase.startsWith('http://') || apiBase.startsWith('https://')) {
    const base = new URL(apiBase)
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
    base.pathname = '/ws'
    base.search = `token=${encodeURIComponent(token)}`
    return base.toString()
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const path = apiBase.endsWith('/api') ? apiBase.slice(0, -4) : apiBase
  return `${protocol}//${window.location.host}${path || ''}/ws?token=${encodeURIComponent(token)}`
}

function scheduleReconnect() {
  if (reconnectTimer || !auth.isLoggedIn) return
  if (reconnectCount >= MAX_RECONNECT) {
    // 超过最大重试次数，停止重连，避免无限刷日志
    return
  }
  // 指数退避：3s, 6s, 12s, 24s, ... 最大 60s
  const delay = Math.min(BASE_RECONNECT_DELAY * Math.pow(2, reconnectCount), 60000)
  reconnectCount++
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null
    connectRealtime()
  }, delay)
}

function connectRealtime() {
  closeRealtime()
  const url = buildWsUrl()
  if (!url) return

  socket = new WebSocket(url)
  socket.addEventListener('open', () => {
    // 连接成功，重置重连计数器
    reconnectCount = 0
    heartbeat = window.setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ping' }))
      }
    }, 20000)
  })

  socket.addEventListener('message', (event) => {
    try {
      const payload = JSON.parse(String(event.data || '{}'))
      if (payload.type === 'hello' || payload.type === 'pong') return
      inbox.applyRealtime(payload)
    } catch {
      // ignore malformed realtime frames
    }
  })

  socket.addEventListener('close', () => {
    clearRealtimeTimers()
    socket = null
    scheduleReconnect()
  })

  socket.addEventListener('error', () => {
    closeRealtime()
    scheduleReconnect()
  })
}

onMounted(async () => {
  ui.initTheme()
  await auth.restoreSession()
  await inbox.hydrate()
  if (auth.isLoggedIn) {
    connectRealtime()
    // 恢复会话后识别用户
    tracker.identify(auth.user?.id ?? null)
  }
  ui.bindGlobalHotkeys()
  // 路由变化时上报页面浏览事件
  router.afterEach((to) => {
    trackEvent('community.post.viewed', {
      page: to.name as string,
      path: to.path,
    })
  })
})

watch(() => auth.accessToken, async (token, previous) => {
  if (token && token !== previous) {
    await inbox.hydrate(true)
    connectRealtime()
    // 登录后识别用户
    tracker.identify(auth.user?.id ?? null)
    trackEvent('user.login', { method: 'session_restore' })
    return
  }

  if (!token && previous) {
    closeRealtime()
    inbox.reset()
    // 退出后清除用户标识
    tracker.identify(null)
  }
})

watch(() => ui.themeMode, (mode) => {
  ui.applyTheme(mode)
})

onBeforeUnmount(() => {
  closeRealtime()
})
</script>

<template>
  <NavBar />
  <main id="main">
    <RouterView v-slot="{ Component, route }">
      <transition name="route" mode="out-in">
        <component :is="Component" :key="route.fullPath" />
      </transition>
    </RouterView>
  </main>
  <LoginModal />
  <PublishModal />
  <MessageDrawer />
  <NotificationPanel />
  <SearchOverlay />
  <DetailRouter />
  <ToastHost />
</template>
