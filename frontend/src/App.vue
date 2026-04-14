<script setup lang="ts">
import { onMounted } from 'vue'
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

onMounted(async () => {
  await auth.restoreSession()
  await inbox.hydrate()
  ui.bindGlobalHotkeys()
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
