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

const auth = useAuthStore()
const inbox = useInboxStore()
const ui = useUiStore()

let socket: WebSocket | null = null
let heartbeat: number | null = null
let reconnectTimer: number | null = null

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
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null
    connectRealtime()
  }, 3000)
}

function connectRealtime() {
  closeRealtime()
  const url = buildWsUrl()
  if (!url) return

  socket = new WebSocket(url)
  socket.addEventListener('open', () => {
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
  if (auth.isLoggedIn) connectRealtime()
  ui.bindGlobalHotkeys()
})

watch(() => auth.accessToken, async (token, previous) => {
  if (token && token !== previous) {
    await inbox.hydrate(true)
    connectRealtime()
    return
  }

  if (!token && previous) {
    closeRealtime()
    inbox.reset()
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
