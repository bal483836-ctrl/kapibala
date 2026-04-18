<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'

const router = useRouter()
const ui = useUiStore()
const inbox = useInboxStore()
const dmDraft = ref('')
const sending = ref(false)

const filtered = computed(() => ui.msgDrawerTab === 'dm' ? inbox.dmThreads : inbox.notificationItems)
const activeNotification = computed(() => ui.msgDrawerTab === 'notif' ? inbox.activeNotification : null)
const activeThread = computed(() => ui.msgDrawerTab === 'dm' ? inbox.activeThread : null)
const activeMessages = computed(() => ui.msgDrawerTab === 'dm' ? inbox.activeMessages : [])

watch(() => ui.msgDrawerOpen, async (open) => {
  if (!open) {
    dmDraft.value = ''
    return
  }
  await inbox.hydrate()
  inbox.ensureActive(ui.msgDrawerTab)
  if (ui.msgDrawerTab === 'dm' && inbox.activeThread) {
    await inbox.hydrateThread(inbox.activeThread.peerId)
  }
}, { immediate: true })

watch(() => ui.msgDrawerTab, async () => {
  inbox.ensureActive(ui.msgDrawerTab)
  dmDraft.value = ''
  if (ui.msgDrawerTab === 'dm' && inbox.activeThread) {
    await inbox.hydrateThread(inbox.activeThread.peerId)
  }
})

async function select(id: string) {
  ui.msgDrawerExpanded = true
  await inbox.select(id, ui.msgDrawerTab)
}

async function markAll() {
  await inbox.markAll(ui.msgDrawerTab)
  inbox.ensureActive(ui.msgDrawerTab)
  ui.toast(`已将${ui.msgDrawerTab === 'dm' ? '私信' : '通知'}标记为已读`, 'success')
}

function formatInboxTime(value?: string) {
  if (!value) return '刚刚'
  const date = new Date(value)
  const diff = Date.now() - date.getTime()
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < hour) return `${Math.max(1, Math.floor(diff / minute))} 分钟前`
  if (diff < day) return `${Math.max(1, Math.floor(diff / hour))} 小时前`
  if (diff < 7 * day) return `${Math.max(1, Math.floor(diff / day))} 天前`
  return date.toLocaleDateString()
}

function openReference() {
  const refUrl = activeNotification.value?.refUrl
  if (!refUrl) return
  ui.closeMsgDrawer()
  if (refUrl.startsWith('/')) {
    router.push(refUrl)
    return
  }
  window.open(refUrl, '_blank', 'noopener,noreferrer')
}

async function sendDM() {
  const message = dmDraft.value.trim()
  const thread = activeThread.value
  if (!message || !thread || sending.value) return
  sending.value = true
  try {
    await inbox.sendDm(thread.peerId, message)
    await inbox.hydrateThread(thread.peerId, true)
    ui.msgDrawerExpanded = true
    dmDraft.value = ''
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="overlay" :class="{ open: ui.msgDrawerOpen }" @click="ui.closeMsgDrawer()"></div>
  <aside class="side-panel msg-drawer" :class="{ open: ui.msgDrawerOpen, expanded: ui.msgDrawerExpanded }" :data-msg-tab="ui.msgDrawerTab">
    <div class="msg-drawer-tabs">
      <button class="msg-drawer-tab" :class="{ on: ui.msgDrawerTab === 'notif' }" @click="ui.msgDrawerTab = 'notif'">
        通知
        <span v-if="inbox.unreadNotificationCount" class="msg-drawer-tab-badge">{{ inbox.unreadNotificationCount }}</span>
      </button>
      <button class="msg-drawer-tab" :class="{ on: ui.msgDrawerTab === 'dm' }" @click="ui.msgDrawerTab = 'dm'">
        私信
        <span v-if="inbox.unreadDmCount" class="msg-drawer-tab-badge">{{ inbox.unreadDmCount }}</span>
      </button>
      <div style="margin-left:auto; display:flex; gap:8px; align-items:center; padding-right:10px">
        <button class="btn btn-g btn-xs" @click="markAll">全部已读</button>
        <button class="btn btn-g btn-xs" @click="ui.closeMsgDrawer()">✕</button>
      </div>
    </div>
    <div class="msg-drawer-shell">
      <div class="msg-drawer-list">
        <div class="msg-drawer-caption">
          <span>{{ ui.msgDrawerTab === 'dm' ? '私信会话' : '最新通知' }}</span>
          <span>{{ filtered.length }}</span>
        </div>
        <div class="msg-drawer-items">
          <div v-if="inbox.loading" class="msg-drawer-empty">
            <div class="msg-drawer-empty-card">
              <strong>加载中</strong>
              <p>正在同步{{ ui.msgDrawerTab === 'dm' ? '私信' : '通知' }}数据</p>
            </div>
          </div>
          <template v-else-if="ui.msgDrawerTab === 'notif'">
            <button
              v-for="it in inbox.notificationItems"
              :key="it.id"
              class="msg-drawer-item"
              :class="{ active: inbox.activeId === it.id, unread: !it.read }"
              @click="select(it.id)"
            >
              <div class="msg-thread-top" style="display:flex; gap:10px">
                <div class="msg-drawer-ava" :class="{ 'msg-thread-ava': true }">{{ (it.avatar || it.title)[0]?.toUpperCase?.() || 'K' }}</div>
                <div class="msg-thread-copy" style="flex:1; min-width:0">
                  <div class="msg-thread-name" style="font-size:12.5px;color:var(--tx);font-weight:500">{{ it.title }}</div>
                  <div class="msg-thread-preview" style="font-size:11px;color:var(--tx3);margin-top:2px;line-height:1.4">{{ it.body }}</div>
                  <div class="msg-thread-meta" style="font-size:10px;color:var(--tx3);margin-top:4px">{{ formatInboxTime(it.createdAt) }}</div>
                </div>
              </div>
            </button>
          </template>
          <template v-else>
            <button
              v-for="it in inbox.dmThreads"
              :key="it.id"
              class="msg-drawer-item"
              :class="{ active: inbox.activeId === it.id, unread: !!it.unreadCount }"
              @click="select(it.id)"
            >
              <div class="msg-thread-top" style="display:flex; gap:10px">
                <div class="msg-drawer-ava" :class="{ 'msg-thread-ava': true }">{{ (it.avatar || it.title)[0]?.toUpperCase?.() || 'K' }}</div>
                <div class="msg-thread-copy" style="flex:1; min-width:0">
                  <div class="msg-thread-name" style="font-size:12.5px;color:var(--tx);font-weight:500">{{ it.title }}</div>
                  <div class="msg-thread-preview" style="font-size:11px;color:var(--tx3);margin-top:2px;line-height:1.4">{{ it.lastMessage }}</div>
                  <div class="msg-thread-meta" style="font-size:10px;color:var(--tx3);margin-top:4px; display:flex; justify-content:space-between; gap:8px">
                    <span>{{ formatInboxTime(it.lastMessageAt) }}</span>
                    <span v-if="it.unreadCount">未读 {{ it.unreadCount }}</span>
                  </div>
                </div>
              </div>
            </button>
          </template>
          <div v-if="!inbox.loading && !filtered.length" class="msg-drawer-empty">
            <div class="msg-drawer-empty-card">
              <strong>暂无{{ ui.msgDrawerTab === 'dm' ? '私信' : '通知' }}</strong>
              <p>当有互动发生时会显示在这里</p>
            </div>
          </div>
        </div>
      </div>

      <section class="msg-drawer-detail">
        <template v-if="ui.msgDrawerTab === 'notif' && activeNotification">
          <div class="msg-drawer-head">
            <div class="msg-drawer-profile">
              <div class="msg-drawer-ava">{{ (activeNotification.avatar || activeNotification.title)[0].toUpperCase() }}</div>
              <div>
                <div class="msg-drawer-name">{{ activeNotification.title }}</div>
                <div class="msg-drawer-meta">{{ formatInboxTime(activeNotification.createdAt) }}</div>
              </div>
            </div>
            <span class="msg-drawer-tag">{{ activeNotification.type }}</span>
          </div>
          <div class="msg-drawer-body">
            <div class="msg-drawer-card">
              <div class="msg-drawer-card-title">内容</div>
              <div class="msg-drawer-card-copy">{{ activeNotification.body || '（无内容）' }}</div>
              <button v-if="activeNotification.refUrl" class="btn btn-g btn-xs" style="margin-top:12px" @click="openReference">打开关联内容</button>
            </div>
          </div>
        </template>

        <template v-else-if="ui.msgDrawerTab === 'dm' && activeThread">
          <div class="msg-drawer-head">
            <div class="msg-drawer-profile">
              <div class="msg-drawer-ava">{{ (activeThread.avatar || activeThread.title)[0].toUpperCase() }}</div>
              <div>
                <div class="msg-drawer-name">{{ activeThread.title }}</div>
                <div class="msg-drawer-meta">{{ activeThread.subtitle || '私信会话' }}</div>
              </div>
            </div>
            <span class="msg-drawer-tag">DM</span>
          </div>
          <div class="msg-drawer-body">
            <div class="msg-drawer-card">
              <div class="msg-drawer-card-title">会话记录</div>
              <div v-if="activeMessages.length" style="display:flex; flex-direction:column; gap:10px; margin-top:12px">
                <div
                  v-for="message in activeMessages"
                  :key="message.id"
                  :style="{
                    alignSelf: message.direction === 'out' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: message.direction === 'out' ? 'rgba(124,92,255,.14)' : 'rgba(255,255,255,.06)',
                    border: '1px solid rgba(255,255,255,.08)',
                    borderRadius: '14px',
                    padding: '10px 12px'
                  }"
                >
                  <div style="white-space:pre-wrap; line-height:1.5">{{ message.content }}</div>
                  <div style="font-size:10px; color:var(--tx3); margin-top:6px">{{ formatInboxTime(message.createdAt) }}</div>
                </div>
              </div>
              <div v-else class="msg-drawer-card-copy">暂无消息记录</div>
            </div>
          </div>
          <div class="msg-drawer-compose" style="display:block">
            <div class="msg-drawer-compose-box">
              <textarea v-model="dmDraft" placeholder="输入消息，Enter 发送" @keydown.enter.prevent="sendDM"></textarea>
              <button class="btn btn-p btn-sm" :disabled="sending" @click="sendDM">{{ sending ? '发送中...' : '发送' }}</button>
            </div>
          </div>
        </template>

        <div v-else class="msg-drawer-empty">
          <div class="msg-drawer-empty-card">
            <strong>选择左侧一条</strong>
            <p>{{ ui.msgDrawerTab === 'dm' ? '查看会话记录并继续回复' : '查看通知详情' }}</p>
          </div>
        </div>
      </section>
    </div>
  </aside>
</template>
