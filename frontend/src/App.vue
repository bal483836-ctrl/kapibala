<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import NavBar from '@/components/global/NavBar.vue'
import LoginModal from '@/components/global/LoginModal.vue'
import PublishModal from '@/components/modals/PublishModal.vue'
import MessageDrawer from '@/components/global/MessageDrawer.vue'
import NotificationPanel from '@/components/global/NotificationPanel.vue'
import SearchOverlay from '@/components/global/SearchOverlay.vue'
import ToastHost from '@/components/global/ToastHost.vue'
import DetailRouter from '@/components/modals/DetailRouter.vue'
import ReportModal from '@/components/global/ReportModal.vue'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { useUiStore } from '@/stores/ui'

const auth = useAuthStore()
const inbox = useInboxStore()
const ui = useUiStore()

let socket: WebSocket | null = null
let heartbeat: number | null = null
let reconnectTimer: number | null = null
let reconnectCount = 0
const MAX_RECONNECT = 10
const BASE_RECONNECT_DELAY = 3000

function identifyTrackingUser(userId: string | null) {
  import('@/lib/track')
    .then(({ tracker }) => tracker.identify(userId))
    .catch(() => undefined)
}

function trackSessionRestoreLogin() {
  import('@/lib/track')
    .then(({ trackEvent }) => trackEvent('user.login', { method: 'session_restore' }))
    .catch(() => undefined)
}

function hydrateInboxInBackground(force = false) {
  if (!auth.isLoggedIn) return
  const run = () => {
    inbox.hydrate(force).catch(() => undefined)
  }
  const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void, opts?: { timeout?: number }) => number)
  if (ric) ric(run, { timeout: 1200 })
  else window.setTimeout(run, 0)
}

function routeViewKey(route: RouteLocationNormalizedLoaded) {
  const params = Object.entries(route.params || {})
    .map(([key, value]) => `${key}:${Array.isArray(value) ? value.join(',') : String(value ?? '')}`)
    .sort()
    .join('|')
  return `${String(route.name || route.path)}:${params}`
}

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
    const basePath = base.pathname.replace(/\/$/, '')
    const wsBasePath = basePath && basePath !== '/' ? basePath : '/api'
    base.pathname = `${wsBasePath}/ws`
    base.search = `token=${encodeURIComponent(token)}`
    return base.toString()
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const basePath = apiBase.replace(/\/$/, '')
  const wsBasePath = basePath && basePath !== '/' ? basePath : '/api'
  return `${protocol}//${window.location.host}${wsBasePath}/ws?token=${encodeURIComponent(token)}`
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
      if (payload.type === 'site-config.updated') {
        window.dispatchEvent(new CustomEvent('kpbl:site-config-updated', { detail: payload }))
        return
      }
      if (payload.type === 'content.reviewed' || payload.type === 'content.submitted') {
        window.dispatchEvent(new CustomEvent('kpbl:content-sync', { detail: payload }))
        return
      }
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

onMounted(() => {
  ui.initTheme()
  ui.bindGlobalHotkeys()

  auth.restoreSession()
    .then(() => {
      if (!auth.isLoggedIn) return
      connectRealtime()
      hydrateInboxInBackground()
      identifyTrackingUser(auth.user?.id ?? null)
    })
    .catch(() => undefined)
})

watch(() => auth.accessToken, (token, previous) => {
  if (token && token !== previous) {
    connectRealtime()
    hydrateInboxInBackground(true)
    identifyTrackingUser(auth.user?.id ?? null)
    trackSessionRestoreLogin()
    return
  }

  if (!token && previous) {
    closeRealtime()
    inbox.reset()
    identifyTrackingUser(null)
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
      <transition name="route">
        <component :is="Component" :key="routeViewKey(route)" />
      </transition>
    </RouterView>
  </main>
  <LoginModal />
  <PublishModal />
  <MessageDrawer />
  <NotificationPanel />
  <SearchOverlay />
  <DetailRouter />
  <ReportModal v-model="ui.reportOpen" :target="ui.reportTarget" @submitted="ui.closeReport()" />
  <ToastHost />
</template>
