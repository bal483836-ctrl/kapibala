<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'
import { NotificationApi } from '@/api/endpoints'
import type { NotificationItem } from '@/types'

const ui = useUiStore()
const items = ref<NotificationItem[]>([])
const activeId = ref<string | null>(null)
const dmDraft = ref('')

async function load() {
  try { items.value = await NotificationApi.list() } catch { /* offline demo fine */ }
}

onMounted(load)

const filtered = computed(() => items.value.filter((i) => ui.msgDrawerTab === 'dm' ? i.type === 'dm' : i.type !== 'dm'))
const active = computed(() => items.value.find((i) => i.id === activeId.value))

function select(id: string) {
  activeId.value = id
  ui.msgDrawerExpanded = true
  NotificationApi.markRead(id).catch(() => undefined)
  const found = items.value.find((i) => i.id === id)
  if (found) found.read = true
}

async function markAll() {
  await NotificationApi.markAllRead().catch(() => undefined)
  items.value.forEach((i) => (i.read = true))
  ui.toast('已全部标记为已读', 'success')
}

function sendDM() {
  if (!dmDraft.value.trim()) return
  ui.toast('已发送', 'success')
  dmDraft.value = ''
}
</script>

<template>
  <div class="overlay" :class="{ open: ui.msgDrawerOpen }" @click="ui.closeMsgDrawer()"></div>
  <aside class="side-panel msg-drawer" :class="{ open: ui.msgDrawerOpen, expanded: ui.msgDrawerExpanded }" :data-msg-tab="ui.msgDrawerTab">
    <div class="msg-drawer-tabs">
      <button class="msg-drawer-tab" :class="{ on: ui.msgDrawerTab === 'notif' }" @click="ui.msgDrawerTab = 'notif'">通知</button>
      <button class="msg-drawer-tab" :class="{ on: ui.msgDrawerTab === 'dm' }" @click="ui.msgDrawerTab = 'dm'">私信</button>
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
          <button v-for="it in filtered" :key="it.id"
                  class="msg-drawer-item"
                  :class="{ active: activeId === it.id, unread: !it.read }"
                  @click="select(it.id)">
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
          <div v-if="!filtered.length" class="msg-drawer-empty">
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
