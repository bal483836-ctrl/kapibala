<!-- 中文：全局消息抽屉。整合通知/公告/回复/订单/私信多个 Tab 的消息列表与详情。 -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { MessageCenterItem, MessageCenterTab } from '@/types'
import { useUiStore } from '@/stores/ui'
import { useInboxStore } from '@/stores/inbox'
import { useAuthStore } from '@/stores/auth'
import { renderMarkdown } from '@/utils/markdown'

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
  { key: 'announcement', label: '公告' },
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
  if (tab === 'announcement') return inbox.announcements.filter(i => i.unread).length
  if (tab === 'reply') return inbox.unreadReplyCount
  if (tab === 'order') return inbox.unreadOrderCount
  return inbox.unreadDmCount
}

function tabCaption(tab: MessageCenterTab) {
  if (tab === 'notification') return '站内提醒会在这里集中展示，可查看动态详情。'
  if (tab === 'announcement') return '平台官方公告会在这里展示。'
  if (tab === 'reply') return '点击"回复我的"会直接定位到对应内容区的评论区。'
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

const API_ORIGIN = (() => {
  const base = import.meta.env.VITE_API_BASE || '/api'
  if (base.startsWith('http')) {
    try { return new URL(base).origin } catch { return '' }
  }
  return ''
})()

function resolveAvatarSrc(avatar: string | null | undefined): string {
  if (!avatar) return ''
  if (avatar.startsWith('http') || avatar.startsWith('//')) return avatar
  // 相对路径：拼接后端 origin
  return API_ORIGIN ? `${API_ORIGIN}${avatar}` : avatar
}

function hasRealAvatar(item: MessageCenterItem | null): boolean {
  return !!(item?.actorAvatar)
}

function isOfficial(item: MessageCenterItem | null): boolean {
  return !!(item?.official || item?.meta?.official)
}

function hasMarkdownDetail(item: MessageCenterItem | null): boolean {
  const md = item?.detailMarkdown || item?.meta?.detailMarkdown || ''
  return md.trim().length > 0
}

function getMarkdownHtml(item: MessageCenterItem | null): string {
  const md = item?.detailMarkdown || item?.meta?.detailMarkdown || ''
  if (!md.trim()) return ''
  return renderMarkdown(md)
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
              <div class="msg-thread-ava" :class="{ 'is-official': isOfficial(item) }" :style="hasRealAvatar(item) ? {} : avatarStyle(item)">
                <img v-if="hasRealAvatar(item)" :src="resolveAvatarSrc(item.actorAvatar)" class="msg-thread-ava-img" />
                <template v-else>{{ item.actorLabel }}</template>
              </div>

              <div class="msg-thread-copy">
                <div class="msg-thread-name">
                  {{ item.actorName }}
                  <span v-if="isOfficial(item)" class="msg-official-badge">官方</span>
                </div>
                <div class="msg-thread-meta">
                  <span v-if="item.sourceTitle">《{{ item.sourceTitle }}》</span>
                  <span v-if="item.sourceTitle">·</span>
                  <span>{{ formatInboxTime(item.createdAt) }}</span>
                </div>
              </div>
            </div>
            <div class="msg-thread-title">{{ item.title }}</div>
            <div v-if="ui.msgDrawerTab !== 'notification' && ui.msgDrawerTab !== 'announcement'" class="msg-thread-preview">{{ item.summary }}</div>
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
                <div class="msg-chat-ava" :class="{ 'is-official': isOfficial(activeItem) }" :style="hasRealAvatar(activeItem) ? {} : avatarStyle(activeItem)">
                  <img v-if="hasRealAvatar(activeItem)" :src="resolveAvatarSrc(activeItem.actorAvatar)" class="msg-chat-ava-img" />
                  <template v-else>{{ activeItem.actorLabel }}</template>
                </div>
                <div>
                  <div class="msg-chat-name">
                    {{ activeItem.actorName }}
                    <span v-if="isOfficial(activeItem)" class="msg-official-badge">官方</span>
                  </div>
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

            <!-- 公告 tab：展示完整 Markdown 正文 -->
            <template v-else-if="ui.msgDrawerTab === 'announcement'">
              <div class="msg-chat-body">
                <div v-if="hasMarkdownDetail(activeItem)" class="msg-announcement-body">
                  <div class="msg-md-body" v-html="getMarkdownHtml(activeItem)"></div>
                </div>
                <div v-else class="msg-detail-card">
                  <div class="msg-detail-title">{{ activeItem.detailTitle }}</div>
                  <div class="msg-detail-copy">{{ activeItem.detailBody }}</div>
                </div>
              </div>
            </template>

            <!-- 其他通知 tab -->
            <template v-else>
              <div class="msg-chat-body">
                <div class="msg-detail-card">
                  <div class="msg-detail-title">{{ activeItem.detailTitle }}</div>
                  <div class="msg-detail-copy">{{ activeItem.detailBody }}</div>
                </div>
                <div v-if="activeItem.refUrl" class="msg-detail-card compact">
                  <div class="msg-detail-title">关联内容</div>
                  <div class="msg-detail-copy">点击下方按鈕可跳转到原文位置，继续互动或查看上下文。</div>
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
/* ── 抽屉容器 ── */
.message-center-drawer{
  width:min(1100px,calc(100vw - 16px));
  right:-1200px;
  background:var(--s1);
  border-left:.5px solid var(--bd2);
  overflow:hidden;
}
.message-center-drawer.open,
.message-center-drawer.expanded{right:0}

/* ── 顶部标题栏 ── */
.msg-panel-head{
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:12px 14px 11px;
  border-bottom:.5px solid var(--bd);
  background:var(--s1);
  flex-shrink:0;
}
.msg-panel-title{font-size:14px;font-weight:700;color:var(--tx)}
.msg-panel-head-actions{display:flex;align-items:center;gap:8px}
.msg-top-btn,
.msg-close-btn,
.msg-panel-tab,
.msg-thread,
.msg-chip,
.msg-primary-btn,
.msg-secondary-btn{font-family:inherit}
.msg-top-btn{
  border:.5px solid var(--bd2);
  background:var(--s2);
  color:var(--tx2);
  border-radius:6px;
  padding:4px 10px;
  font-size:11px;
  cursor:pointer;
  transition:all .15s;
}
.msg-top-btn:hover{border-color:var(--bd3);color:var(--tx)}
.msg-close-btn{
  border:none;
  background:transparent;
  color:var(--tx3);
  font-size:15px;
  cursor:pointer;
  line-height:1;
  transition:color .15s;
}
.msg-close-btn:hover{color:var(--tx)}

/* ── Tab 栏 ── */
.msg-panel-tabs{
  display:flex;
  gap:20px;
  padding:0 16px;
  border-bottom:.5px solid var(--bd);
  background:var(--s1);
  flex-shrink:0;
}
.msg-panel-tab{
  border:none;
  background:transparent;
  color:var(--tx2);
  padding:10px 0 9px;
  font-size:12.5px;
  cursor:pointer;
  border-bottom:2px solid transparent;
  transition:color .15s;
}
.msg-panel-tab.on{color:var(--al);border-bottom-color:var(--amber)}

/* ── 主体双列布局 ── */
.msg-center{display:flex;min-height:0;flex:1;height:calc(100vh - 90px)}
.msg-sidebar{
  width:320px;
  min-width:320px;
  border-right:.5px solid var(--bd);
  background:var(--s1);
  display:flex;
  flex-direction:column;
  min-height:0;
  transition:width .22s ease,min-width .22s ease;
}
.message-center-drawer[data-msg-tab="dm"] .msg-sidebar{
  width:240px;
  min-width:240px;
}

/* ── 侧边栏说明行 ── */
.msg-drawer-caption{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  font-size:11px;
  line-height:1.5;
  color:var(--tx3);
  padding:10px 12px 8px;
  flex-shrink:0;
}
.msg-drawer-caption strong{font-size:12px;color:var(--tx2)}

/* ── 消息线程列表 ── */
.msg-thread-list{flex:1;overflow-y:auto;padding:0 10px 12px}
.msg-thread{
  width:100%;
  border-radius:10px;
  border:.5px solid transparent;
  background:transparent;
  color:var(--tx);
  padding:10px 12px;
  text-align:left;
  cursor:pointer;
  transition:all .15s ease;
  margin-bottom:6px;
}
.msg-thread:hover{background:var(--s2);border-color:var(--bd)}
.msg-thread.active{
  background:var(--ad);
  border-color:var(--ad2);
  box-shadow:0 4px 12px rgba(0,0,0,.06);
}
.msg-thread.unread{position:relative}
.msg-thread.unread::after{
  content:'';
  position:absolute;
  top:14px;
  right:12px;
  width:7px;
  height:7px;
  border-radius:50%;
  background:var(--amber);
  box-shadow:0 0 0 3px var(--ad);
}
.msg-thread-top{display:flex;align-items:center;gap:8px;margin-bottom:7px}
.msg-thread-ava,
.msg-chat-ava{
  width:36px;
  height:36px;
  border-radius:10px;
  display:flex;
  align-items:center;
  justify-content:center;
  font-weight:700;
  color:#fff;
  background:linear-gradient(135deg,#4292dd,#2757a6);
  flex-shrink:0;
  font-size:13px;
}
.msg-thread-copy{min-width:0;flex:1}
.msg-thread-name{font-size:12.5px;font-weight:600;color:var(--tx)}
.msg-thread-meta{font-size:11px;color:var(--tx3);margin-top:2px}
.msg-thread-title{font-size:12.5px;font-weight:600;line-height:1.4;margin-bottom:4px;color:var(--tx);padding-right:14px}
.msg-thread-preview{font-size:11.5px;line-height:1.65;color:var(--tx2)}

/* DM 模式下线程项精简 */
.message-center-drawer[data-msg-tab="dm"] .msg-thread{
  padding:8px 8px 8px 6px;
  border-radius:8px;
  margin-bottom:4px;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-top{margin-bottom:0;gap:8px}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-ava{
  width:32px;
  height:32px;
  border-radius:8px;
  font-size:12px;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-copy{display:flex;align-items:center;min-width:0}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-name{
  font-size:12.5px;
  padding-right:8px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.message-center-drawer[data-msg-tab="dm"] .msg-thread-meta,
.message-center-drawer[data-msg-tab="dm"] .msg-thread-title,
.message-center-drawer[data-msg-tab="dm"] .msg-thread-preview{display:none}

/* ── 右侧详情区 ── */
.msg-main{flex:1;min-width:0;display:flex;background:var(--s2);min-height:0}
.msg-chat{display:flex;flex-direction:column;flex:1;min-height:0}
.msg-chat-head{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:14px 18px;
  border-bottom:.5px solid var(--bd);
  background:var(--s1);
  flex-shrink:0;
}
.msg-chat-profile{display:flex;align-items:center;gap:10px;min-width:0}
.msg-chat-name{font-size:13.5px;font-weight:700;color:var(--tx)}
.msg-chat-sub{margin-top:2px;font-size:11.5px;color:var(--tx2)}
.msg-chat-sub.is-dm{display:flex;align-items:center;gap:6px}
.msg-presence-badge{
  display:inline-flex;
  align-items:center;
  gap:6px;
  color:var(--teal);
  font-size:11.5px;
}
.msg-presence-badge.offline{color:var(--tx2)}
.msg-presence-dot{
  width:6px;
  height:6px;
  border-radius:999px;
  background:var(--teal);
  box-shadow:0 0 0 3px var(--td);
}
.msg-presence-badge.offline .msg-presence-dot{
  background:var(--tx3);
  box-shadow:none;
}
.msg-chat-tag{
  border-radius:999px;
  border:.5px solid var(--ad2);
  background:var(--ad);
  color:var(--al);
  padding:4px 10px;
  font-size:11px;
  white-space:nowrap;
}

/* ── 聊天/详情主体 ── */
.msg-chat-body{
  flex:1;
  overflow-y:auto;
  padding:16px 18px;
  display:flex;
  flex-direction:column;
  gap:12px;
  background:var(--s2);
}
.message-center-drawer[data-msg-tab="dm"] .msg-chat-body.is-chat{padding:14px 16px 10px}
.msg-detail-card{
  border:.5px solid var(--bd2);
  border-radius:10px;
  background:var(--s1);
  padding:14px 16px;
}
.msg-detail-card.compact{padding:12px 14px}
.msg-detail-title{font-size:13px;font-weight:700;color:var(--tx);margin-bottom:8px}
.msg-detail-copy{font-size:12.5px;line-height:1.75;color:var(--tx2);white-space:pre-wrap}
.msg-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.msg-kv-card{
  border:.5px solid var(--bd);
  border-radius:8px;
  background:var(--s3);
  padding:10px 12px;
}
.msg-kv-card .k{font-size:11px;color:var(--tx3);margin-bottom:5px}
.msg-kv-card .v{font-size:13px;color:var(--tx);font-weight:600;line-height:1.5}
.msg-order-editor{display:flex;flex-direction:column;gap:8px}
.msg-order-editor label{font-size:12px;color:var(--tx2)}
.msg-order-editor textarea,
.msg-compose-box textarea{
  width:100%;
  resize:none;
  border:none;
  outline:none;
  background:transparent;
  color:var(--tx);
  font-size:13px;
  line-height:1.7;
  min-height:80px;
}
.msg-order-editor textarea{
  border:.5px solid var(--bd2);
  border-radius:8px;
  background:var(--s1);
  padding:10px 12px;
}

/* ── 快捷操作 & 按钮 ── */
.msg-order-actions,
.msg-quick-actions{
  display:flex;
  gap:7px;
  flex-wrap:wrap;
  padding:0 18px 14px;
  flex-shrink:0;
}
.msg-quick-actions.standalone{padding-top:0}
.msg-chip,
.msg-secondary-btn,
.msg-primary-btn,
.msg-send-btn{
  border-radius:7px;
  padding:6px 12px;
  font-size:12px;
  cursor:pointer;
  transition:all .15s;
}
.msg-chip,
.msg-secondary-btn{
  border:.5px solid var(--bd2);
  background:var(--s1);
  color:var(--tx2);
}
.msg-chip:hover,
.msg-secondary-btn:hover{border-color:var(--bd3);color:var(--tx)}
.msg-secondary-btn.inline{margin-top:10px}
.msg-primary-btn,
.msg-send-btn{
  border:none;
  background:var(--amber);
  color:var(--primary-contrast);
  font-weight:600;
  box-shadow:var(--primary-btn-shadow);
}
.msg-primary-btn:hover,
.msg-send-btn:hover{background:var(--al)}
.msg-primary-btn:disabled,
.msg-send-btn:disabled{opacity:.5;cursor:not-allowed}

/* ── 气泡 ── */
.msg-bubble-wrap{display:flex;flex-direction:column;gap:10px}
.msg-bubble{
  max-width:78%;
  border-radius:12px;
  padding:10px 13px;
  border:.5px solid var(--bd);
  background:var(--s1);
}
.msg-bubble.mine{align-self:flex-end;background:var(--ad);border-color:var(--ad2)}
.msg-bubble.their{align-self:flex-start}
.message-center-drawer[data-msg-tab="dm"] .msg-bubble{max-width:min(88%,560px)}
.msg-bubble-text{font-size:13px;line-height:1.7;color:var(--tx);white-space:pre-wrap}
.msg-bubble-time{font-size:11px;color:var(--tx3);margin-top:6px}

/* ── 输入框 ── */
.msg-chat-compose{padding:0 18px 14px;flex-shrink:0}
.msg-compose-box{
  display:flex;
  align-items:flex-end;
  gap:10px;
  border:.5px solid var(--bd2);
  background:var(--s1);
  border-radius:10px;
  padding:10px 12px 10px 14px;
}
.msg-compose-box:focus-within{border-color:var(--amber)}
.msg-compose-box textarea{min-height:56px}

/* ── 空状态 ── */
.msg-main-empty,
.msg-drawer-empty{display:flex;align-items:center;justify-content:center;flex:1;padding:24px}
.msg-drawer-empty-card{
  width:min(280px,100%);
  border:.5px solid var(--bd);
  border-radius:10px;
  background:var(--s1);
  padding:20px 18px;
  text-align:center;
}
.msg-drawer-empty-card strong{display:block;font-size:13px;color:var(--tx);margin-bottom:6px}
.msg-drawer-empty-card p{margin:0;font-size:12px;line-height:1.7;color:var(--tx2)}
.msg-sidebar-empty{margin:10px 0 0}
.msg-main-empty-card{background:var(--s2)}

/* ── 响应式 ── */
@media (max-width: 900px){
  .message-center-drawer{width:100vw;right:-100vw}
  .msg-center{flex-direction:column;height:calc(100vh - 90px)}
  .msg-sidebar,.message-center-drawer[data-msg-tab="dm"] .msg-sidebar{width:100%;min-width:0;max-height:40vh}
  .msg-detail-grid{grid-template-columns:1fr}
}
@media (max-width: 600px){
  .msg-panel-tabs{gap:14px;padding:0 10px;overflow-x:auto}
  .msg-panel-head{padding:10px 12px}
  .msg-sidebar,.msg-chat-head,.msg-chat-body,.msg-chat-compose,.msg-order-actions,.msg-quick-actions{padding-left:10px;padding-right:10px}
  .msg-thread-list{padding:0 10px 10px}
  .msg-thread-ava,.msg-chat-ava{width:30px;height:30px;border-radius:8px}
  .msg-thread-title,.msg-detail-title,.msg-chat-name{font-size:12.5px}
  .msg-thread-preview,.msg-detail-copy,.msg-bubble-text{font-size:12px}
  .msg-bubble{max-width:90%}
}

/* ── 官方标签 ── */
.msg-official-badge{
  display:inline-block;
  font-size:9px;
  font-weight:700;
  color:#b8860b;
  background:linear-gradient(135deg,#fff8e1,#ffecb3);
  border:1px solid #f0d58c;
  border-radius:3px;
  padding:1px 5px;
  margin-left:5px;
  vertical-align:middle;
  letter-spacing:0.04em;
}

/* ── 真实头像图片 ── */
.msg-thread-ava-img,
.msg-chat-ava-img{
  width:100%;
  height:100%;
  border-radius:50%;
  object-fit:cover;
}

/* ── 官方公告头像金色边框 ── */
.msg-thread-ava.is-official,
.msg-chat-ava.is-official{
  border:2px solid #f0d58c;
  box-shadow:0 0 0 1px rgba(200,132,46,.25);
}

/* ── Markdown 详情卡片 ── */
.msg-md-card{
  border-top:1px solid var(--bd);
  padding-top:12px;
  margin-top:8px;
}
.msg-md-body{
  font-size:13px;
  line-height:1.7;
  color:var(--tx);
  word-break:break-word;
}
.msg-md-body h1,.msg-md-body h2,.msg-md-body h3{
  font-weight:700;
  margin:12px 0 6px;
  color:var(--tx);
}
.msg-md-body h1{font-size:18px}
.msg-md-body h2{font-size:16px}
.msg-md-body h3{font-size:14px}
.msg-md-body p{margin:6px 0}
.msg-md-body ul,.msg-md-body ol{
  padding-left:20px;
  margin:6px 0;
}
.msg-md-body li{margin:3px 0}
.msg-md-body code{
  font-size:12px;
  background:var(--s2);
  padding:1px 4px;
  border-radius:3px;
  color:var(--tx2);
}
.msg-md-body pre{
  background:var(--s2);
  border-radius:6px;
  padding:10px 12px;
  overflow-x:auto;
  margin:8px 0;
}
.msg-md-body pre code{
  background:none;
  padding:0;
}
.msg-md-body blockquote{
  border-left:3px solid var(--bd3);
  padding-left:12px;
  margin:8px 0;
  color:var(--tx2);
  font-style:italic;
}
.msg-md-body img{
  max-width:100%;
  border-radius:6px;
  margin:8px 0;
}
.msg-md-body a{
  color:#c8842e;
  text-decoration:underline;
}
.msg-md-body table{
  width:100%;
  border-collapse:collapse;
  margin:8px 0;
  font-size:12px;
}
.msg-md-body th,.msg-md-body td{
  border:1px solid var(--bd);
  padding:6px 8px;
  text-align:left;
}
.msg-md-body th{
  background:var(--s2);
  font-weight:600;
}

/* 公告正文区域 */
.msg-announcement-body{
  padding:18px 20px;
  flex:1;
  overflow-y:auto;
}
.msg-announcement-body .msg-md-body{
  font-size:14px;
  line-height:1.8;
}
</style>
