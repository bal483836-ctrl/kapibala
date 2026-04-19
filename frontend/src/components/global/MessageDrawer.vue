<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { MessageCenterItem, MessageCenterTab } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'
import { useAuthStore } from '@/stores/auth'

const router = useRouter()
const ui = useUiStore()
const inbox = useInboxStore()
const auth = useAuthStore()

const dmDraft = ref('')
const orderDeliverable = ref('')
const sending = ref(false)
const acting = ref(false)

const tabs: Array<{ key: MessageCenterTab; label: string }> = [
  { key: 'notification', label: '通知' },
  { key: 'dm', label: '私信' },
  { key: 'order', label: '订单' },
  { key: 'reply', label: '回复我的' }
]

const filtered = computed(() => inbox.currentItems(ui.msgDrawerTab))
const activeItem = computed(() => inbox.currentActive(ui.msgDrawerTab))
const activeMessages = computed(() => ui.msgDrawerTab === 'dm' ? inbox.activeMessages : [])

watch(() => ui.msgDrawerOpen, async (open) => {
  if (!open) {
    dmDraft.value = ''
    orderDeliverable.value = ''
    return
  }
  ui.msgDrawerExpanded = true
  await inbox.hydrate()
  inbox.ensureActive(ui.msgDrawerTab)
  const current = inbox.currentActive(ui.msgDrawerTab)
  if (ui.msgDrawerTab === 'dm' && current?.peerId) {
    await inbox.hydrateThread(current.peerId)
  }
  if (ui.msgDrawerTab === 'order') {
    orderDeliverable.value = current?.deliverable || current?.requirement || ''
  }
}, { immediate: true })

watch(() => ui.msgDrawerTab, async (tab) => {
  ui.msgDrawerExpanded = true
  inbox.ensureActive(tab)
  dmDraft.value = ''
  const current = inbox.currentActive(tab)
  if (tab === 'dm' && current?.peerId) {
    await inbox.hydrateThread(current.peerId)
  }
  if (tab === 'order') {
    orderDeliverable.value = current?.deliverable || current?.requirement || ''
  }
})

watch(activeItem, (item) => {
  if (ui.msgDrawerTab === 'order') {
    orderDeliverable.value = item?.deliverable || item?.requirement || ''
  }
})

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

function tabCount(tab: MessageCenterTab) {
  if (tab === 'notification') return inbox.unreadNotificationCount
  if (tab === 'reply') return inbox.unreadReplyCount
  if (tab === 'order') return inbox.unreadOrderCount
  return inbox.unreadDmCount
}

function tabCaption(tab: MessageCenterTab) {
  if (tab === 'notification') return '站内提醒会在这里集中展示，可查看动态详情。'
  if (tab === 'reply') return '点击“回复我的”会直接定位到对应内容区的评论区。'
  if (tab === 'order') return '订单消息会展示状态、金额和后续操作。'
  return '点击任意私信进入对话框，支持继续发送消息。'
}

function badgeClass(tab: MessageCenterTab) {
  return `msg-chat-tag is-${tab}`
}

const dmAvatarPalette = [
  'linear-gradient(135deg,#5b8def 0%,#7c4dff 100%)',
  'linear-gradient(135deg,#ef8f6b 0%,#9b4dff 100%)',
  'linear-gradient(135deg,#47c6a3 0%,#2e6cff 100%)',
  'linear-gradient(135deg,#f3b457 0%,#dd6b4d 100%)',
  'linear-gradient(135deg,#56c3ff 0%,#19a07d 100%)'
] as const

const dmProfileMap: Record<string, { avatarColor: string; presenceLabel: string; quickActions: string[] }> = {
  product_xiaolin: {
    avatarColor: 'linear-gradient(135deg,#ef8f6b 0%,#9b4dff 100%)',
    presenceLabel: '在线 · 通常 5 分钟内回复',
    quickActions: ['帮我把这个需求拆成下一步', '你先给我一个最小实现方案', '这块我们继续贴近原型细节']
  },
  deeplearner_zh: {
    avatarColor: 'linear-gradient(135deg,#47c6a3 0%,#2e6cff 100%)',
    presenceLabel: '离线 · 最近 2 小时活跃',
    quickActions: ['继续讲一下块级并行', '给我一个最小实现示例', '这部分适合放到学习树哪里']
  }
}

const defaultDmQuickActions = ['你好，我们继续这个话题', '可以给我一个更具体的示例吗', '这部分你建议我先做哪一步']

function hashDmSeed(seed: string) {
  return Array.from(seed).reduce((total, char, index) => total + char.charCodeAt(0) * (index + 1), 0)
}

function fallbackDmAvatarColor(seed: string) {
  const normalized = seed.trim() || 'kapibala'
  return dmAvatarPalette[hashDmSeed(normalized) % dmAvatarPalette.length]
}

function resolveDmPresentation(item: Pick<MessageCenterItem, 'peerId' | 'subtitle' | 'actorName' | 'actorSubtitle' | 'avatarColor' | 'quickActions' | 'createdAt'> | null) {
  const username = item?.subtitle || ''
  const matched = username ? dmProfileMap[username] : undefined
  const seed = item?.peerId || username || item?.actorName || 'kapibala'

  return {
    avatarColor: item?.avatarColor || matched?.avatarColor || fallbackDmAvatarColor(seed),
    presenceLabel: item?.actorSubtitle || matched?.presenceLabel || `在线 · ${formatInboxTime(item?.createdAt)}`,
    quickActions: item?.quickActions?.length ? item.quickActions : matched?.quickActions || defaultDmQuickActions
  }
}

function avatarStyle(item: MessageCenterItem | null) {
  return { background: resolveDmPresentation(item).avatarColor }
}

function presenceLabel(item: MessageCenterItem | null) {
  return resolveDmPresentation(item).presenceLabel
}

function isOfflinePresence(item: MessageCenterItem | null) {
  return presenceLabel(item).includes('离线')
}

function dmQuickActions(item: MessageCenterItem | null) {
  return resolveDmPresentation(item).quickActions
}

function isBuyer(item: MessageCenterItem | null) {
  return !!item && item.buyerId === auth.user?.id
}

function canDeliver(item: MessageCenterItem | null) {
  return !!item && item.tab === 'order' && !isBuyer(item) && !['completed', 'cancelled', 'refunded'].includes(item.status || '')
}

function canConfirm(item: MessageCenterItem | null) {
  return !!item && item.tab === 'order' && isBuyer(item) && ['in_progress', 'confirmed'].includes(item.status || '')
}

async function select(id: string) {
  ui.msgDrawerExpanded = true
  await inbox.select(id, ui.msgDrawerTab)
}

async function markAll() {
  await inbox.markAll(ui.msgDrawerTab)
  inbox.ensureActive(ui.msgDrawerTab)
  ui.toast('已将当前标签全部标记为已读', 'success')
}

function closeDrawer() {
  ui.closeMsgDrawer()
}

function openReference(item: MessageCenterItem | null = activeItem.value) {
  const refUrl = item?.refUrl
  if (!refUrl) return
  ui.closeMsgDrawer()
  if (refUrl.startsWith('/')) {
    router.push(refUrl)
    return
  }
  window.open(refUrl, '_blank', 'noopener,noreferrer')
}

function ensureDmThread(
  peerId: string,
  actorName: string,
  actorAvatar?: string | null,
  subtitle?: string,
  actorSubtitle?: string,
  avatarColor?: string,
  quickActions?: string[]
) {
  const existing = inbox.dmThreads.find((item) => item.peerId === peerId)
  if (existing) return existing

  const createdAt = new Date().toISOString()
  const presentation = resolveDmPresentation({
    peerId,
    subtitle: subtitle || '',
    actorName,
    actorSubtitle,
    avatarColor,
    quickActions,
    createdAt
  })

  const placeholder: MessageCenterItem = {
    id: peerId,
    tab: 'dm',
    unread: false,
    badgeLabel: '私信',
    actorName,
    actorAvatar: actorAvatar || null,
    actorLabel: actorName.slice(0, 1).toUpperCase() || 'K',
    actorSubtitle: presentation.presenceLabel,
    avatarColor: presentation.avatarColor,
    sourceTitle: '',
    title: '开启新的私信对话',
    summary: '输入消息后即可向对方发起私信。',
    detailTitle: actorName,
    detailBody: '输入消息后即可向对方发起私信。',
    createdAt,
    quickActions: presentation.quickActions,
    peerId,
    unreadCount: 0,
    subtitle: subtitle || '',
    avatar: actorAvatar || null
  }
  inbox.dmThreads = [placeholder, ...inbox.dmThreads]
  return placeholder
}

async function openOrderDm() {
  const item = activeItem.value
  if (!item?.peerId) return
  ensureDmThread(item.peerId, item.actorName, item.actorAvatar, item.subtitle, item.actorSubtitle, item.avatarColor, item.quickActions)
  ui.msgDrawerTab = 'dm'
  await inbox.select(item.peerId, 'dm')
}

async function sendDM() {
  const item = activeItem.value
  const peerId = item?.peerId
  const message = dmDraft.value.trim()
  if (!peerId || !message || sending.value) return
  sending.value = true
  try {
    await inbox.sendDm(peerId, message)
    await inbox.hydrateThread(peerId, true)
    dmDraft.value = ''
  } finally {
    sending.value = false
  }
}

async function useQuickAction(text: string) {
  if (ui.msgDrawerTab === 'dm') {
    dmDraft.value = text
    return
  }
  if (ui.msgDrawerTab === 'order') {
    if (text.includes('联系')) {
      await openOrderDm()
      return
    }
    if (text.includes('确认收货')) {
      await confirmOrder()
      return
    }
    if (text.includes('去订单页')) {
      openReference(activeItem.value)
      return
    }
    orderDeliverable.value = text
    return
  }
  openReference(activeItem.value)
}

async function submitDeliver() {
  const item = activeItem.value
  const deliverable = orderDeliverable.value.trim()
  if (!item?.orderId || !deliverable || acting.value) return
  acting.value = true
  try {
    await inbox.deliverOrder(item.orderId, deliverable)
    ui.toast('已提交交付说明', 'success')
  } finally {
    acting.value = false
  }
}

async function confirmOrder() {
  const item = activeItem.value
  if (!item?.orderId || acting.value) return
  acting.value = true
  try {
    await inbox.confirmOrder(item.orderId, { rating: 5 })
    ui.toast('已确认收货', 'success')
  } finally {
    acting.value = false
  }
}
</script>

<template>
  <div class="overlay" :class="{ open: ui.msgDrawerOpen }" @click="closeDrawer"></div>
  <aside class="side-panel msg-drawer message-center-drawer" :class="{ open: ui.msgDrawerOpen, expanded: ui.msgDrawerExpanded }" :data-msg-tab="ui.msgDrawerTab">
    <div class="msg-panel-head">
      <div class="msg-panel-title">消息</div>
      <div class="msg-panel-head-actions">
        <button class="msg-top-btn" @click="markAll">全部已读</button>
        <button class="msg-close-btn" @click="closeDrawer">✕</button>
      </div>
    </div>

    <div class="msg-panel-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="msg-panel-tab"
        :class="{ on: ui.msgDrawerTab === tab.key }"
        @click="ui.msgDrawerTab = tab.key"
      >
        {{ tab.label }}
      </button>
    </div>

    <div class="msg-center" :class="{ 'chat-open': !!activeItem }">
      <section class="msg-sidebar">
        <div class="msg-drawer-caption">
          <span>{{ tabCaption(ui.msgDrawerTab) }}</span>
          <strong>{{ filtered.length }} 条</strong>
        </div>

        <div class="msg-thread-list">
          <button
            v-for="item in filtered"
            :key="item.id"
            class="msg-thread"
            :class="{ active: activeItem?.id === item.id, unread: item.unread }"
            @click="select(item.id)"
          >
              <div class="msg-thread-top">
              <div class="msg-thread-ava" :style="avatarStyle(item)">{{ item.actorLabel }}</div>

              <div class="msg-thread-copy">
                <div class="msg-thread-name">{{ item.actorName }}</div>
                <div class="msg-thread-meta">
                  <span v-if="item.sourceTitle">《{{ item.sourceTitle }}》</span>
                  <span v-if="item.sourceTitle">·</span>
                  <span>{{ formatInboxTime(item.createdAt) }}</span>
                </div>
              </div>
            </div>
            <div class="msg-thread-title">{{ item.title }}</div>
            <div class="msg-thread-preview">{{ item.summary }}</div>
          </button>

          <div v-if="!inbox.loading && !filtered.length" class="msg-drawer-empty-card msg-sidebar-empty">
            <strong>暂无消息</strong>
            <p>当前标签暂时没有可展示的记录。</p>
          </div>
        </div>
      </section>

      <section class="msg-main">
        <template v-if="activeItem">
          <div class="msg-chat on">
            <div class="msg-chat-head">
              <div class="msg-chat-profile">
                <div class="msg-chat-ava" :style="avatarStyle(activeItem)">{{ activeItem.actorLabel }}</div>
                <div>
                  <div class="msg-chat-name">{{ activeItem.actorName }}</div>
                  <div class="msg-chat-sub" :class="{ 'is-dm': ui.msgDrawerTab === 'dm' }">
                    <template v-if="ui.msgDrawerTab === 'dm'">
                      <span class="msg-presence-badge" :class="{ offline: isOfflinePresence(activeItem) }">
                        <span class="msg-presence-dot"></span>
                        {{ presenceLabel(activeItem) }}
                      </span>
                    </template>
                    <template v-else>
                      <template v-if="activeItem.sourceTitle">《{{ activeItem.sourceTitle }}》 · </template>
                      {{ activeItem.actorSubtitle || formatInboxTime(activeItem.createdAt) }}
                    </template>
                  </div>
                </div>
              </div>
              <span :class="badgeClass(ui.msgDrawerTab)">{{ activeItem.badgeLabel }}</span>
            </div>

            <template v-if="ui.msgDrawerTab === 'dm'">
              <div class="msg-chat-body is-chat">
                <div v-if="activeMessages.length" class="msg-bubble-wrap">
                  <div
                    v-for="message in activeMessages"
                    :key="message.id"
                    class="msg-bubble"
                    :class="message.direction === 'out' ? 'mine' : 'their'"
                  >
                    <div class="msg-bubble-text">{{ message.content }}</div>
                    <div class="msg-bubble-time">{{ formatInboxTime(message.createdAt) }}</div>
                  </div>
                </div>
                <div v-else class="msg-drawer-empty-card msg-main-empty-card">
                  <strong>还没有聊天记录</strong>
                  <p>输入一条消息，开始这段私信对话。</p>
                </div>
              </div>
              <div v-if="dmQuickActions(activeItem).length" class="msg-quick-actions">
                <button v-for="action in dmQuickActions(activeItem)" :key="action" class="msg-chip" @click="useQuickAction(action)">{{ action }}</button>
              </div>
              <div class="msg-chat-compose">
                <div class="msg-compose-box">
                  <textarea
                    v-model="dmDraft"
                    placeholder="输入消息，按 Enter 发送，Shift + Enter 换行"
                    @keydown.enter.exact.prevent="sendDM"
                  ></textarea>
                  <button class="msg-send-btn" :disabled="sending" @click="sendDM">{{ sending ? '发送中' : '发送' }}</button>
                </div>
              </div>
            </template>

            <template v-else-if="ui.msgDrawerTab === 'order'">
              <div class="msg-chat-body">
                <div class="msg-detail-card">
                  <div class="msg-detail-title">{{ activeItem.detailTitle }}</div>
                  <div class="msg-detail-copy">{{ activeItem.detailBody }}</div>
                </div>

                <div class="msg-detail-grid">
                  <div class="msg-kv-card">
                    <div class="k">订单编号</div>
                    <div class="v">#{{ activeItem.orderId }}</div>
                  </div>
                  <div class="msg-kv-card">
                    <div class="k">服务商</div>
                    <div class="v">{{ activeItem.actorName }}</div>
                  </div>
                  <div class="msg-kv-card">
                    <div class="k">金额</div>
                    <div class="v">¥ {{ Number(activeItem.amount || 0).toLocaleString('zh-CN') }}</div>
                  </div>
                  <div class="msg-kv-card">
                    <div class="k">当前状态</div>
                    <div class="v">{{ activeItem.statusLabel || '处理中' }}</div>
                  </div>
                </div>

                <div class="msg-detail-card">
                  <div class="msg-detail-title">交付说明</div>
                  <div class="msg-detail-copy" v-if="activeItem.deliverable || activeItem.requirement">{{ activeItem.deliverable || activeItem.requirement }}</div>
                  <div class="msg-detail-copy" v-else>当前订单尚未填写交付说明。</div>
                </div>

                <div v-if="canDeliver(activeItem)" class="msg-order-editor">
                  <label>补充交付内容</label>
                  <textarea v-model="orderDeliverable" placeholder="输入本次交付文档、部署说明或下一步沟通内容"></textarea>
                </div>
              </div>
              <div class="msg-order-actions">
                <button v-if="canConfirm(activeItem)" class="msg-primary-btn" :disabled="acting" @click="confirmOrder">确认收货</button>
                <button class="msg-secondary-btn" @click="openOrderDm">联系{{ isBuyer(activeItem) ? '卖家' : '买家' }}</button>
                <button class="msg-secondary-btn" @click="openReference(activeItem)">去订单页</button>
                <button v-if="canDeliver(activeItem)" class="msg-primary-btn" :disabled="acting || !orderDeliverable.trim()" @click="submitDeliver">提交交付</button>
              </div>
            </template>

            <template v-else>
              <div class="msg-chat-body">
                <div class="msg-detail-card">
                  <div class="msg-detail-title">{{ activeItem.detailTitle }}</div>
                  <div class="msg-detail-copy">{{ activeItem.detailBody }}</div>
                </div>
                <div v-if="activeItem.refUrl" class="msg-detail-card compact">
                  <div class="msg-detail-title">关联内容</div>
                  <div class="msg-detail-copy">点击下方按钮可跳转到原文位置，继续互动或查看上下文。</div>
                  <button class="msg-secondary-btn inline" @click="openReference(activeItem)">打开关联内容</button>
                </div>
              </div>
              <div v-if="activeItem.quickActions?.length" class="msg-quick-actions standalone">
                <button v-for="action in activeItem.quickActions" :key="action" class="msg-chip" @click="useQuickAction(action)">{{ action }}</button>
              </div>
            </template>
          </div>
        </template>

        <div v-else class="msg-drawer-empty msg-main-empty">
          <div class="msg-drawer-empty-card msg-main-empty-card">
            <strong>选择一条消息</strong>
            <p>左侧列表中选择一条记录后，这里会展示完整详情与后续操作。</p>
          </div>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.message-center-drawer{
  width:min(1128px,calc(100vw - 24px));
  right:-1200px;
  background:#171412;
  border-left:.5px solid rgba(255,255,255,.08);
  overflow:hidden;
}
.message-center-drawer.open,
.message-center-drawer.expanded{right:0}
.msg-panel-head{
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:18px 18px 16px;
  border-bottom:.5px solid rgba(255,255,255,.08);
  background:rgba(255,255,255,.015);
}
.msg-panel-title{font-size:18px;font-weight:700;color:#f5f1eb}
.msg-panel-head-actions{display:flex;align-items:center;gap:10px}
.msg-top-btn,
.msg-close-btn,
.msg-panel-tab,
.msg-thread,
.msg-chip,
.msg-primary-btn,
.msg-secondary-btn{font-family:inherit}
.msg-top-btn{
  border:1px solid rgba(255,255,255,.08);
  background:rgba(255,255,255,.04);
  color:#d8d0c7;
  border-radius:10px;
  padding:8px 12px;
  font-size:12px;
  cursor:pointer;
}
.msg-close-btn{
  border:none;
  background:transparent;
  color:#8c8176;
  font-size:18px;
  cursor:pointer;
}
.msg-panel-tabs{
  display:flex;
  gap:28px;
  padding:0 22px;
  border-bottom:.5px solid rgba(255,255,255,.06);
  background:#171412;
}
.msg-panel-tab{
  border:none;
  background:transparent;
  color:#b3a89c;
  padding:16px 0 14px;
  font-size:14px;
  cursor:pointer;
  border-bottom:2px solid transparent;
}
.msg-panel-tab.on{color:#e3a15f;border-bottom-color:#d98b48}
.msg-center{display:flex;min-height:0;flex:1;height:calc(100vh - 122px)}
.msg-sidebar{
  width:466px;
  min-width:466px;
  border-right:.5px solid rgba(255,255,255,.06);
  background:#171412;
  display:flex;
  flex-direction:column;
  min-height:0;
  transition:width .22s ease,min-width .22s ease;
}
.message-center-drawer[data-msg-tab="dm"] .msg-sidebar{
  width:320px;
  min-width:320px;
}
.msg-drawer-caption{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  font-size:12px;
  line-height:1.6;
  color:#867b71;
  padding:14px 18px 10px;
}
.msg-drawer-caption strong{font-size:14px;color:#cbbfb3}
.msg-thread-list{flex:1;overflow-y:auto;padding:0 18px 18px}
.msg-thread{
  width:100%;
  border-radius:20px;
  border:1px solid transparent;
  background:transparent;
  color:#f3ede4;
  padding:18px;
  text-align:left;
  cursor:pointer;
  transition:all .18s ease;
  margin-bottom:14px;
}
.msg-thread:hover{background:rgba(217,139,72,.05);border-color:rgba(217,139,72,.18)}
.msg-thread.active{
  background:linear-gradient(180deg,rgba(128,78,42,.32),rgba(84,52,31,.18));
  border-color:rgba(217,139,72,.42);
  box-shadow:0 18px 36px rgba(0,0,0,.18);
}
.msg-thread.unread{position:relative}
.msg-thread.unread::after{
  content:'';
  position:absolute;
  top:22px;
  right:18px;
  width:9px;
  height:9px;
  border-radius:50%;
  background:#e39a55;
  box-shadow:0 0 0 4px rgba(227,154,85,.12);
}
.msg-thread-top{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.msg-thread-ava,
.msg-chat-ava{
  width:56px;
  height:56px;
  border-radius:18px;
  display:flex;
  align-items:center;
  justify-content:center;
  font-weight:700;
  color:#ffcf95;
  background:linear-gradient(135deg,#4292dd,#2757a6);
  flex-shrink:0;
  font-size:18px;
}
.msg-thread-copy{min-width:0;flex:1}
.msg-thread-name{font-size:16px;font-weight:700;color:#f5efe7}
.msg-thread-meta{font-size:12px;color:#8f8478;margin-top:4px}
.msg-thread-title{font-size:18px;font-weight:700;line-height:1.45;margin-bottom:8px;color:#f6f1ea;padding-right:18px}
.msg-thread-preview{font-size:14px;line-height:1.75;color:#b6ab9f}
.message-center-drawer[data-msg-tab="dm"] .msg-thread{
  padding:12px 10px 12px 8px;
  border-radius:16px;
  margin-bottom:8px;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-top{margin-bottom:0;gap:10px}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-ava{
  width:40px;
  height:40px;
  border-radius:14px;
  font-size:15px;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-copy{display:flex;align-items:center;min-width:0}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-name{
  font-size:14px;
  padding-right:10px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-meta,
.message-center-drawer[data-msg-tab="dm"] .msg-thread-title,
.message-center-drawer[data-msg-tab="dm"] .msg-thread-preview{display:none}
.msg-main{flex:1;min-width:0;display:flex;background:#1b1815;min-height:0}
.msg-chat{display:flex;flex-direction:column;flex:1;min-height:0}
.msg-chat-head{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:14px;
  padding:22px 28px;
  border-bottom:.5px solid rgba(255,255,255,.06);
  background:rgba(255,255,255,.02);
}
.msg-chat-profile{display:flex;align-items:center;gap:14px;min-width:0}
.msg-chat-name{font-size:18px;font-weight:700;color:#f5efe7}
.msg-chat-sub{margin-top:4px;font-size:13px;color:#8f8478}
.msg-chat-sub.is-dm{display:flex;align-items:center;gap:8px}
.msg-presence-badge{
  display:inline-flex;
  align-items:center;
  gap:8px;
  color:#95d8b2;
}
.msg-presence-badge.offline{color:#b6ab9f}
.msg-presence-dot{
  width:8px;
  height:8px;
  border-radius:999px;
  background:#4fd38b;
  box-shadow:0 0 0 4px rgba(79,211,139,.14);
}
.msg-presence-badge.offline .msg-presence-dot{
  background:#8f8478;
  box-shadow:0 0 0 4px rgba(143,132,120,.14);
}
.msg-chat-tag{
  border-radius:999px;
  border:1px solid rgba(217,139,72,.24);
  background:rgba(217,139,72,.1);
  color:#e6a86c;
  padding:8px 14px;
  font-size:14px;
  white-space:nowrap;
}
.msg-chat-body{flex:1;overflow-y:auto;padding:28px;display:flex;flex-direction:column;gap:18px;background:#1b1815}
.message-center-drawer[data-msg-tab="dm"] .msg-chat-body.is-chat{padding:22px 24px 18px}
.msg-detail-card{
  border:1px solid rgba(255,255,255,.06);
  border-radius:24px;
  background:rgba(255,255,255,.03);
  padding:24px;
}
.msg-detail-card.compact{padding:20px}
.msg-detail-title{font-size:18px;font-weight:700;color:#f5efe7;margin-bottom:14px}
.msg-detail-copy{font-size:16px;line-height:1.8;color:#c0b4a8;white-space:pre-wrap}
.msg-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.msg-kv-card{
  border:1px solid rgba(255,255,255,.06);
  border-radius:20px;
  background:rgba(255,255,255,.025);
  padding:20px 22px;
}
.msg-kv-card .k{font-size:13px;color:#867b71;margin-bottom:10px}
.msg-kv-card .v{font-size:16px;color:#f5efe7;font-weight:600;line-height:1.6}
.msg-order-editor{display:flex;flex-direction:column;gap:10px}
.msg-order-editor label{font-size:14px;color:#c5b8aa}
.msg-order-editor textarea,
.msg-compose-box textarea{
  width:100%;
  resize:none;
  border:none;
  outline:none;
  background:transparent;
  color:#f5efe7;
  font-size:15px;
  line-height:1.75;
  min-height:120px;
}
.msg-order-editor textarea{
  border:1px solid rgba(255,255,255,.08);
  border-radius:22px;
  background:rgba(255,255,255,.025);
  padding:18px 20px;
}
.msg-order-actions,
.msg-quick-actions{
  display:flex;
  gap:10px;
  flex-wrap:wrap;
  padding:0 28px 22px;
}
.msg-quick-actions.standalone{padding-top:0}
.msg-chip,
.msg-secondary-btn,
.msg-primary-btn,
.msg-send-btn{
  border-radius:12px;
  padding:12px 16px;
  font-size:15px;
  cursor:pointer;
}
.msg-chip,
.msg-secondary-btn{
  border:1px solid rgba(255,255,255,.08);
  background:rgba(255,255,255,.03);
  color:#c2b6aa;
}
.msg-secondary-btn.inline{margin-top:16px}
.msg-primary-btn,
.msg-send-btn{
  border:none;
  background:#dc9152;
  color:#28170b;
  font-weight:700;
}
.msg-primary-btn:disabled,
.msg-send-btn:disabled{opacity:.6;cursor:not-allowed}
.msg-bubble-wrap{display:flex;flex-direction:column;gap:16px}
.msg-bubble{
  max-width:78%;
  border-radius:24px;
  padding:18px 20px;
  border:1px solid rgba(255,255,255,.06);
  background:rgba(255,255,255,.035);
}
.msg-bubble.mine{align-self:flex-end;background:rgba(217,139,72,.16);border-color:rgba(217,139,72,.2)}
.msg-bubble.their{align-self:flex-start}
.message-center-drawer[data-msg-tab="dm"] .msg-bubble{max-width:min(88%,760px)}
.msg-bubble-text{font-size:16px;line-height:1.75;color:#f5efe7;white-space:pre-wrap}
.msg-bubble-time{font-size:13px;color:#908478;margin-top:12px}
.msg-chat-compose{padding:0 28px 24px}
.msg-compose-box{
  display:flex;
  align-items:flex-end;
  gap:14px;
  border:1px solid rgba(255,255,255,.08);
  background:rgba(255,255,255,.03);
  border-radius:26px;
  padding:16px 18px 16px 20px;
}
.msg-compose-box textarea{min-height:88px}
.msg-main-empty,
.msg-drawer-empty{display:flex;align-items:center;justify-content:center;flex:1;padding:32px}
.msg-drawer-empty-card{
  width:min(360px,100%);
  border:1px solid rgba(255,255,255,.08);
  border-radius:22px;
  background:rgba(255,255,255,.025);
  padding:28px 24px;
  text-align:center;
}
.msg-drawer-empty-card strong{display:block;font-size:18px;color:#f5efe7;margin-bottom:10px}
.msg-drawer-empty-card p{margin:0;font-size:14px;line-height:1.8;color:#a99d92}
.msg-sidebar-empty{margin:18px 0 0}
.msg-main-empty-card{background:rgba(255,255,255,.02)}
@media (max-width: 1100px){
  .message-center-drawer{width:100vw;right:-100vw}
  .msg-center{flex-direction:column;height:calc(100vh - 122px)}
  .msg-sidebar,.message-center-drawer[data-msg-tab="dm"] .msg-sidebar{width:100%;min-width:0;max-height:44vh}
  .msg-detail-grid{grid-template-columns:1fr}
}
@media (max-width: 720px){
  .msg-panel-tabs{gap:20px;padding:0 14px;overflow-x:auto}
  .msg-panel-head{padding:16px 14px}
  .msg-sidebar,.msg-chat-head,.msg-chat-body,.msg-chat-compose,.msg-order-actions,.msg-quick-actions{padding-left:14px;padding-right:14px}
  .msg-thread-list{padding:0 14px 14px}
  .msg-thread-ava,.msg-chat-ava{width:48px;height:48px;border-radius:16px}
  .msg-thread-title,.msg-detail-title,.msg-chat-name{font-size:16px}
  .msg-thread-preview,.msg-detail-copy,.msg-bubble-text{font-size:14px}
  .msg-bubble{max-width:88%}
}
</style>
