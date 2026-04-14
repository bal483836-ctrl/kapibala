<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'

const ui = useUiStore()
const inbox = useInboxStore()
const dmDraft = ref('')

const filtered = computed(() => ui.msgDrawerTab === 'dm' ? inbox.dmItems : inbox.notificationItems)
const active = computed(() => {
  const current = inbox.activeItem
  if (!current) return null
  return filtered.value.some((item) => item.id === current.id) ? current : null
})

watch(() => ui.msgDrawerOpen, async (open) => {
  if (!open) {
    dmDraft.value = ''
    return
  }
  await inbox.hydrate()
  inbox.ensureActive(ui.msgDrawerTab)
}, { immediate: true })

watch(() => ui.msgDrawerTab, () => {
  inbox.ensureActive(ui.msgDrawerTab)
  dmDraft.value = ''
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

function openReference() {
  if (!active.value?.refUrl) return
  window.open(active.value.refUrl, '_blank', 'noopener,noreferrer')
}

function sendDM() {
  const message = dmDraft.value.trim()
  if (!message) return
  const seed = active.value
  inbox.appendLocalDm(message, {
    title: seed?.title || '新私信',
    avatar: seed?.avatar,
    refUrl: seed?.refUrl
  })
  ui.msgDrawerExpanded = true
  dmDraft.value = ''
  ui.toast('私信已加入当前会话（本地演示）', 'success')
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
          <button
            v-for="it in filtered"
            v-else
            :key="it.id"
            class="msg-drawer-item"
            :class="{ active: inbox.activeId === it.id, unread: !it.read }"
            @click="select(it.id)"
          >
            <div class="msg-thread-top" style="display:flex; gap:10px">
              <div class="msg-drawer-ava" :class="{ 'msg-thread-ava': true }">{{ (it.avatar || it.title)[0].toUpperCase() }}</div>
              <div class="msg-thread-copy" style="flex:1; min-width:0">
                <div class="msg-thread-name" style="font-size:12.5px;color:var(--tx);font-weight:500">{{ it.title }}</div>
                <div class="msg-thread-preview" style="font-size:11px;color:var(--tx3);margin-top:2px;line-height:1.4">
                  {{ it.body }}
                </div>
                <div class="msg-thread-meta" style="font-size:10px;color:var(--tx3);margin-top:4px">
                  {{ new Date(it.createdAt).toLocaleString() }}
                </div>
              </div>
            </div>
          </button>
          <div v-if="!inbox.loading && !filtered.length" class="msg-drawer-empty">
            <div class="msg-drawer-empty-card">
              <strong>暂无{{ ui.msgDrawerTab === 'dm' ? '私信' : '通知' }}</strong>
              <p>当有互动发生时会显示在这里</p>
            </div>
          </div>
        </div>
      </div>

      <section class="msg-drawer-detail">
        <template v-if="active">
          <div class="msg-drawer-head">
            <div class="msg-drawer-profile">
              <div class="msg-drawer-ava">{{ (active.avatar || active.title)[0].toUpperCase() }}</div>
              <div>
                <div class="msg-drawer-name">{{ active.title }}</div>
                <div class="msg-drawer-meta">{{ new Date(active.createdAt).toLocaleString() }}</div>
              </div>
            </div>
            <span class="msg-drawer-tag">{{ active.type }}</span>
          </div>
          <div class="msg-drawer-body">
            <div class="msg-drawer-card">
              <div class="msg-drawer-card-title">内容</div>
              <div class="msg-drawer-card-copy">{{ active.body || '（无内容）' }}</div>
              <button v-if="active.refUrl" class="btn btn-g btn-xs" style="margin-top:12px" @click="openReference">打开关联内容</button>
            </div>
          </div>
          <div v-if="ui.msgDrawerTab === 'dm'" class="msg-drawer-compose" style="display:block">
            <div class="msg-drawer-compose-box">
              <textarea v-model="dmDraft" placeholder="输入消息，Enter 发送" @keydown.enter.prevent="sendDM"></textarea>
              <button class="btn btn-p btn-sm" @click="sendDM">发送</button>
            </div>
          </div>
        </template>
        <div v-else class="msg-drawer-empty">
          <div class="msg-drawer-empty-card">
            <strong>选择左侧一条</strong>
            <p>查看详情或回复</p>
          </div>
        </div>
      </section>
    </div>
  </aside>
</template>
