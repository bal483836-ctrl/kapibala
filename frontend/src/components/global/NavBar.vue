<script setup lang="ts">
import { ref, computed, nextTick, watch } from 'vue'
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
  if (name === 'space') return route.name === 'space'
  if (name === 'notes') return route.name === 'notes'
  if (name === 'plaza') return route.name === 'plaza' || route.name === 'post' || route.name === 'author'
  if (name === 'tools') return route.name === 'tools'
  if (name === 'learn') return route.name === 'learn'
  if (name === 'video') return route.name === 'video'
  return false
}

function go(name: string) { router.push({ name }) }

const unreadCount = computed(() => inbox.totalUnread)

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
  if (!auth.isLoggedIn) { ui.openLogin(); return }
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

// ─── 搜索状态 ──────────────────────────────────────────────────────────────
const searchMode = ref<'kw' | 'ai'>('kw')
const kwInput = ref('')
const aiInput = ref('')
const searchExpanded = ref(false)
const kwInputEl = ref<HTMLInputElement | null>(null)
const aiTextarea = ref<HTMLTextAreaElement | null>(null)
const historyScroll = ref<HTMLDivElement | null>(null)

// ─── 搜索历史（localStorage，两种模式共用） ────────────────────────────────
const HISTORY_KEY = 'kapibala_search_history'
function loadHistory(): string[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]') } catch { return [] }
}
function saveHistory(h: string[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(h))
}
const searchHistory = ref<string[]>(loadHistory())

function addHistory(q: string) {
  if (!q.trim()) return
  const h = searchHistory.value.filter(x => x !== q.trim())
  h.unshift(q.trim())
  searchHistory.value = h.slice(0, 20)
  saveHistory(searchHistory.value)
}
function removeHistory(idx: number) {
  searchHistory.value.splice(idx, 1)
  saveHistory(searchHistory.value)
}
function clearHistory() {
  searchHistory.value = []
  saveHistory([])
}

// ─── 模式切换 ──────────────────────────────────────────────────────────────
function setMode(mode: 'kw' | 'ai') {
  searchMode.value = mode
  searchExpanded.value = true
  nextTick(() => {
    if (mode === 'kw') kwInputEl.value?.focus()
    else { aiTextarea.value?.focus(); autoResize() }
  })
}

// ─── 关键词模式 ────────────────────────────────────────────────────────────
function onKwFocus() { searchExpanded.value = true }
function onKwBlur() { setTimeout(() => { searchExpanded.value = false }, 200) }

function doKwSearch(q?: string) {
  const query = (q ?? kwInput.value).trim()
  if (!query) return
  addHistory(query)
  kwInput.value = ''
  searchExpanded.value = false
  router.push({ name: 'search', query: { q: query, mode: 'kw' } })
}

function onKwKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') { e.preventDefault(); doKwSearch() }
  if (e.key === 'Escape') { searchExpanded.value = false; kwInputEl.value?.blur() }
}

// ─── AI 模式 ───────────────────────────────────────────────────────────────
function onAiFocus() { searchExpanded.value = true }
function onAiBlur() { setTimeout(() => { searchExpanded.value = false }, 200) }

function autoResize() {
  const el = aiTextarea.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 200) + 'px'
}

watch(aiInput, () => nextTick(autoResize))

function doAiSearch(q?: string) {
  const query = (q ?? aiInput.value).trim()
  if (!query) return
  addHistory(query)
  aiInput.value = ''
  nextTick(autoResize)
  searchExpanded.value = false
  router.push({ name: 'search', query: { q: query, mode: 'ai' } })
}

function onAiKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doAiSearch() }
  if (e.key === 'Escape') { searchExpanded.value = false; aiTextarea.value?.blur() }
}

// ─── 历史记录横向滚动 ──────────────────────────────────────────────────────
function onHistoryWheel(e: WheelEvent) {
  const el = historyScroll.value
  if (!el) return
  e.preventDefault()
  el.scrollLeft += e.deltaY
}
</script>

<template>
  <nav>
    <!-- Logo -->
    <div class="logo" @click="go('home')">
      <div style="font-size:22px">🦫</div>
      <div>
        <div class="logo-text">kapibala</div>
        <div class="logo-sub">社区</div>
      </div>
    </div>

    <!-- 导航链接 -->
    <button class="nl" :class="{ on: navIs('home') }" @click="go('home')">首页</button>
    <button class="nl" :class="{ on: navIs('space') }" @click="go('space')">个人空间</button>
    <button class="nl" :class="{ on: navIs('notes') }" @click="router.push({ name: auth.isLoggedIn ? 'notes' : 'home' })">笔记</button>
    <button class="nl" :class="{ on: navIs('plaza') }" @click="go('plaza')">广场</button>
    <button class="nl" :class="{ on: navIs('tools') }" @click="go('tools')">AI工具</button>
    <button class="nl" :class="{ on: navIs('learn') }" @click="go('learn')">学习树</button>
    <button class="nl" :class="{ on: navIs('video') }" @click="go('video')">视频</button>

    <div class="nav-r">

      <!-- ── 统一搜索框容器 ── -->
      <div class="nsearch-wrap" :class="{ expanded: searchExpanded }">

        <!-- 输入行 -->
        <div class="nsearch-input-row">
          <!-- 关键词模式图标 -->
          <svg v-if="searchMode === 'kw'" width="12" height="12" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:var(--tx3);margin-top:1px">
            <circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.2"/>
            <line x1="7.8" y1="7.8" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
          <!-- AI 模式图标 -->
          <svg v-else width="12" height="12" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:var(--amber);margin-top:3px">
            <path d="M6 1.5L7.2 4.8L10.5 6L7.2 7.2L6 10.5L4.8 7.2L1.5 6L4.8 4.8Z" stroke="currentColor" stroke-width="1.2" fill="none"/>
          </svg>

          <!-- 关键词：单行 input -->
          <input
            v-if="searchMode === 'kw'"
            ref="kwInputEl"
            v-model="kwInput"
            class="nsearch-inp"
            placeholder="搜索..."
            @focus="onKwFocus"
            @blur="onKwBlur"
            @keydown="onKwKeydown"
          />
          <!-- AI：自动增高 textarea -->
          <textarea
            v-else
            ref="aiTextarea"
            v-model="aiInput"
            class="nsearch-textarea"
            placeholder="问任何问题..."
            rows="1"
            @focus="onAiFocus"
            @blur="onAiBlur"
            @keydown="onAiKeydown"
            @input="autoResize"
          />

          <!-- 模式切换 -->
          <div class="smtog" @click.stop>
            <button class="smb" :class="{ on: searchMode === 'kw' }" @click.stop="setMode('kw')">关键词</button>
            <button class="smb" :class="{ on: searchMode === 'ai' }" @click.stop="setMode('ai')">AI</button>
          </div>
        </div>

        <!-- 搜索历史（聚焦时展开） -->
        <Transition name="hist">
          <div v-if="searchExpanded" class="nsearch-hist-wrap">
            <div v-if="searchHistory.length === 0" class="nsearch-hist-empty">暂无搜索历史</div>
            <template v-else>
              <div
                ref="historyScroll"
                class="nsearch-hist-scroll"
                @wheel.prevent="onHistoryWheel"
              >
                <div
                  v-for="(item, idx) in searchHistory"
                  :key="idx"
                  class="nsearch-hist-item"
                  @mousedown.prevent="searchMode === 'kw' ? doKwSearch(item) : doAiSearch(item)"
                >
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" style="flex-shrink:0;color:var(--tx3)">
                    <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.3"/>
                    <polyline points="6,3.5 6,6 8,7.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  <span>{{ item }}</span>
                  <button
                    class="nsearch-hist-del"
                    @mousedown.prevent.stop="removeHistory(idx)"
                  >✕</button>
                </div>
              </div>
              <button class="nsearch-hist-clear" @mousedown.prevent="clearHistory">清空</button>
            </template>
          </div>
        </Transition>
      </div>

      <!-- 发布按钮 -->
      <div class="pub-wrap">
        <button class="pub-btn" @click="togglePub">＋ 发布 ▾</button>
        <div class="pmenu" :class="{ open: pubMenuOpen }">
          <div class="pmi" @click="publishAs('article')">📝 写文章</div>
          <div class="pmi" @click="publishAs('video')">🎬 发布视频</div>
          <div class="pmi" @click="publishAs('model')">🤖 上传模型</div>
          <div class="pmi" @click="publishAs('dataset')">📦 上传数据集</div>
          <div class="pmi" @click="publishAs('tool')">🛠 提交工具</div>
          <div class="pmi" @click="publishAs('skill')">✨ 发布 Skill</div>
          <div class="pmi" @click="publishAs('mcp')">🔌 发布 MCP</div>
        </div>
      </div>

      <!-- 通知铃铛 -->
      <div class="ibt" @click="openInbox('notif')">
        🔔
        <div v-if="unreadCount > 0" class="ndot"></div>
      </div>

      <!-- 登录/头像 -->
      <template v-if="auth.isLoggedIn">
        <div class="avb" @click="openAvatar">{{ initials(auth.user?.nickname) }}</div>
        <div class="pmenu" :class="{ open: avatarMenuOpen }" style="right:8px; top:44px">
          <div class="pmi" @click="goProfile('overview')">🏠 个人中心</div>
          <div class="pmi" @click="goProfile('creation')">✨ 创作中心</div>
          <div class="pmi" @click="goProfile('wallet')">💰 钱包</div>
          <div class="pmi" @click="goProfile('settings')">⚙️ 设置</div>
          <div class="pmi" @click="onLogout" style="color:var(--red)">🚪 退出登录</div>
        </div>
      </template>
      <template v-else>
        <button id="nav-login-btn" class="btn btn-p btn-sm" style="height:28px;padding:0 12px;font-size:12px" @click="ui.openLogin()">登录</button>
      </template>
    </div>
  </nav>
</template>

<style scoped>
/* ── 搜索框外层容器 ── */
.nsearch-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--s2);
  border: .5px solid var(--bd2);
  border-radius: 10px;
  min-width: 180px;
  max-width: 400px;
  transition: border-color .2s, box-shadow .2s, max-width .25s;
  overflow: visible;
  z-index: 200;
}

.nsearch-wrap.expanded {
  border-color: var(--amber);
  box-shadow: 0 0 0 2px rgba(245,158,11,.1);
  max-width: 420px;
}

/* ── 输入行 ── */
.nsearch-input-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 8px;
}

/* 关键词单行 input */
.nsearch-inp {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--tx);
  font-size: 12.5px;
  height: 18px;
  line-height: 18px;
  font-family: inherit;
  padding: 0;
}

.nsearch-inp::placeholder { color: var(--tx3); }

/* AI 自动增高 textarea */
.nsearch-textarea {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--tx);
  font-size: 12.5px;
  line-height: 1.55;
  resize: none;
  overflow: hidden;
  min-height: 18px;
  max-height: 200px;
  font-family: inherit;
  padding: 0;
}

.nsearch-textarea::placeholder { color: var(--tx3); }

/* ── 搜索历史区域 ── */
.nsearch-hist-wrap {
  border-top: .5px solid var(--bd);
  padding: 6px 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.nsearch-hist-empty {
  font-size: 11px;
  color: var(--tx3);
  padding: 2px 0;
}

/* 横向单行滚动 */
.nsearch-hist-scroll {
  flex: 1;
  display: flex;
  gap: 5px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
  white-space: nowrap;
}

.nsearch-hist-scroll::-webkit-scrollbar { display: none; }

.nsearch-hist-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--s3);
  border: .5px solid var(--bd);
  border-radius: 6px;
  padding: 3px 7px;
  font-size: 11px;
  color: var(--tx2);
  cursor: pointer;
  flex-shrink: 0;
  transition: background .15s, border-color .15s;
  max-width: 120px;
}

.nsearch-hist-item span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nsearch-hist-item:hover {
  background: rgba(245,158,11,.1);
  border-color: rgba(245,158,11,.3);
  color: var(--tx);
}

.nsearch-hist-del {
  background: transparent;
  border: none;
  color: var(--tx3);
  font-size: 9px;
  cursor: pointer;
  padding: 0 0 0 2px;
  line-height: 1;
  opacity: 0;
  transition: opacity .15s;
  flex-shrink: 0;
}

.nsearch-hist-item:hover .nsearch-hist-del { opacity: 1; }

.nsearch-hist-clear {
  flex-shrink: 0;
  background: transparent;
  border: none;
  color: var(--tx3);
  font-size: 10.5px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
  transition: color .15s;
}

.nsearch-hist-clear:hover { color: #ef4444; }

/* 历史区域展开动画 */
.hist-enter-active,
.hist-leave-active {
  transition: max-height .2s ease, opacity .15s ease;
  max-height: 48px;
  overflow: hidden;
}

.hist-enter-from,
.hist-leave-to {
  max-height: 0;
  opacity: 0;
}
</style>
