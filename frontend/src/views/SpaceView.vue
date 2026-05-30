<!-- 中文：我的空间视图。整合笔记、Idea、内容草稿、AI 助手等个人创作工作台入口。 -->
<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { NoteApi, UserApi, LearnApi, WalletApi } from '@/api/endpoints'
import type { Note, LearnTrack, AiUsageOverview, ProfileCenterStats } from '@/types'


const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()

// ── 时钟 ──
const clockTime = ref('')
const clockDate = ref('')
let clockTimer: ReturnType<typeof setInterval>
function updateClock() {
  const now = new Date()
  clockTime.value = now.toLocaleTimeString('zh-CN', { hour12: false })
  clockDate.value = now.toLocaleDateString('zh-CN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

// ── 2026年中国法定节假日和调休数据 ──
const cnHolidays: Record<string, 'holiday' | 'workday'> = {
  '2026-1-1': 'holiday', '2026-1-2': 'holiday', '2026-1-3': 'holiday',
  '2026-1-28': 'holiday', '2026-1-29': 'holiday', '2026-1-30': 'holiday',
  '2026-1-31': 'holiday', '2026-2-1': 'holiday', '2026-2-2': 'holiday',
  '2026-2-3': 'holiday', '2026-2-4': 'holiday',
  '2026-1-24': 'workday', '2026-2-7': 'workday',
  '2026-4-5': 'holiday', '2026-4-6': 'holiday',
  '2026-5-1': 'holiday', '2026-5-2': 'holiday', '2026-5-3': 'holiday',
  '2026-5-4': 'holiday', '2026-5-5': 'holiday',
  '2026-4-26': 'workday',
  '2026-6-19': 'holiday', '2026-6-20': 'holiday', '2026-6-21': 'holiday',
  '2026-9-24': 'holiday', '2026-9-25': 'holiday', '2026-9-26': 'holiday',
  '2026-10-1': 'holiday', '2026-10-2': 'holiday', '2026-10-3': 'holiday',
  '2026-10-4': 'holiday', '2026-10-5': 'holiday', '2026-10-6': 'holiday',
  '2026-10-7': 'holiday',
  '2026-9-27': 'workday', '2026-10-10': 'workday',
}

// ── Token 趋势数据（真实值） ──
interface TokenDayData { day: string; val: number; model: string; cny: number }
const tokenData = ref<TokenDayData[]>([])
const tokenDataLoading = ref(false)
const maxToken = computed(() => Math.max(1, ...tokenData.value.map(d => d.val)))
const hoveredBar = ref<number | null>(null)

// ── 待办清单 ──
type TodoItem = { id: number; text: string; done: boolean; time?: string }
const todos = ref<TodoItem[]>([])
const showTodoModal = ref(false)
const newTodoText = ref('')
const newTodoTime = ref('')
const allDone = computed(() => todos.value.length > 0 && todos.value.every(t => t.done))

// 从 localStorage 恢复待办数据
function loadTodosFromStorage() {
  try {
    const stored = localStorage.getItem('kapibala.space.todos')
    if (stored) {
      todos.value = JSON.parse(stored)
    }
  } catch { /* noop */ }
}

function saveTodosToStorage() {
  localStorage.setItem('kapibala.space.todos', JSON.stringify(todos.value))
}


// ── 组件内提醒时间设置 ──
const editingReminderId = ref<number | null>(null)
const editingReminderTime = ref('')

function openReminderEditor(todo: TodoItem, event: Event) {
  event.stopPropagation()
  editingReminderId.value = todo.id
  editingReminderTime.value = todo.time || ''
  nextTick(() => {
    const input = document.querySelector('.reminder-editor-input') as HTMLInputElement
    if (input) input.focus()
  })
}

function saveReminder() {
  const todo = todos.value.find(t => t.id === editingReminderId.value)
  if (!todo) return
  if (editingReminderTime.value && /^\d{2}:\d{2}$/.test(editingReminderTime.value)) {
    todo.time = editingReminderTime.value
    scheduleReminder(todo)
    ui.toast(`已设置 ${editingReminderTime.value} 提醒`, 'success')
  } else if (!editingReminderTime.value) {
    todo.time = undefined
    if (reminderTimers.has(todo.id)) {
      clearTimeout(reminderTimers.get(todo.id)!)
      reminderTimers.delete(todo.id)
    }
    ui.toast('已取消提醒', 'info')
  }
  editingReminderId.value = null
  editingReminderTime.value = ''
  saveTodosToStorage()
}

function cancelReminderEdit() {
  editingReminderId.value = null
  editingReminderTime.value = ''
}

// ── 提醒通知：站内右下角提示（无音），站外浏览器通知+提示音 ──
const globalReminder = ref<{ show: boolean; text: string; time: string }>({ show: false, text: '', time: '' })
let globalReminderTimer: ReturnType<typeof setTimeout> | null = null

function playNotificationSound() {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
    const playBeep = (startTime: number, freq: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, startTime)
      gain.gain.setValueAtTime(0, startTime)
      gain.gain.linearRampToValueAtTime(0.3, startTime + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.25)
      osc.start(startTime)
      osc.stop(startTime + 0.3)
    }
    const now = ctx.currentTime
    playBeep(now, 880)
    playBeep(now + 0.3, 1047)
    playBeep(now + 0.6, 1319)
  } catch { /* silent fallback */ }
}

function showGlobalReminder(todo: TodoItem) {
  if (document.hidden) {
    playNotificationSound()
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('待办提醒 - kapibala', {
        body: `${todo.text}${todo.time ? ' (' + todo.time + ')' : ''}`,
        icon: '/favicon.ico',
        tag: 'todo-reminder-' + todo.id,
      })
    }
  } else {
    globalReminder.value = { show: true, text: todo.text, time: todo.time || '' }
    if (globalReminderTimer) clearTimeout(globalReminderTimer)
    globalReminderTimer = setTimeout(() => {
      globalReminder.value.show = false
    }, 10000)
  }
}

function dismissReminder() {
  globalReminder.value.show = false
  if (globalReminderTimer) clearTimeout(globalReminderTimer)
}

function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission()
  }
}

function toggleTodo(id: number) {
  const todo = todos.value.find(t => t.id === id)
  if (!todo) return
  todo.done = !todo.done
  if (todo.done) ui.toast('已完成', 'success')
  saveTodosToStorage()
}

function removeTodo(id: number) {
  const idx = todos.value.findIndex(t => t.id === id)
  if (idx >= 0) {
    todos.value.splice(idx, 1)
    saveTodosToStorage()
    ui.toast('已删除', 'info')
  }
}

function addTodo() {
  if (!newTodoText.value.trim()) return
  const newItem: TodoItem = {
    id: Date.now(),
    text: newTodoText.value.trim(),
    done: false,
    time: newTodoTime.value || undefined
  }
  todos.value.push(newItem)
  if (newItem.time) scheduleReminder(newItem)
  newTodoText.value = ''
  newTodoTime.value = ''
  showTodoModal.value = false
  saveTodosToStorage()
  ui.toast('待办已添加', 'success')
}

// ── 定时提醒 ──
const reminderTimers = new Map<number, ReturnType<typeof setTimeout>>()

function scheduleReminder(todo: TodoItem) {
  if (!todo.time || todo.done) return
  if (reminderTimers.has(todo.id)) {
    clearTimeout(reminderTimers.get(todo.id)!)
    reminderTimers.delete(todo.id)
  }
  const [h, m] = todo.time.split(':').map(Number)
  const now = new Date()
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0)
  const diff = target.getTime() - now.getTime()
  if (diff > 0) {
    const timer = setTimeout(() => {
      showGlobalReminder(todo)
      reminderTimers.delete(todo.id)
    }, diff)
    reminderTimers.set(todo.id, timer)
  }
}

// ── 编辑布局模式 ──
const LAYOUT_STORAGE_KEY = 'kapibala.space.layout'

interface WidgetLayout {
  order: string[]  // 卡片顺序（data-widget-id 数组）
  sizes: Record<string, { width?: string; height?: string }>  // 卡片自定义尺寸
}

const editMode = ref(false)
let dragSrc: HTMLElement | null = null

// 保存布局到 localStorage
function saveLayoutToStorage() {
  const grid = document.getElementById('dashGrid')
  if (!grid) return
  const widgets = grid.querySelectorAll('.dw[data-widget-id]')
  const order: string[] = []
  const sizes: Record<string, { width?: string; height?: string }> = {}
  widgets.forEach(el => {
    const wid = (el as HTMLElement).dataset.widgetId!
    order.push(wid)
    const style = (el as HTMLElement).style
    if (style.width || style.height) {
      sizes[wid] = {}
      if (style.width) sizes[wid].width = style.width
      if (style.height) sizes[wid].height = style.height
    }
  })
  const layout: WidgetLayout = { order, sizes }
  localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout))
}

// 从 localStorage 恢复布局
function restoreLayoutFromStorage() {
  try {
    const stored = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!stored) return
    const layout: WidgetLayout = JSON.parse(stored)
    const grid = document.getElementById('dashGrid')
    if (!grid) return

    // 恢复顺序
    if (layout.order && layout.order.length > 0) {
      const widgetMap = new Map<string, HTMLElement>()
      grid.querySelectorAll('.dw[data-widget-id]').forEach(el => {
        widgetMap.set((el as HTMLElement).dataset.widgetId!, el as HTMLElement)
      })
      // 按保存的顺序重新插入卡片
      for (const wid of layout.order) {
        const el = widgetMap.get(wid)
        if (el) grid.appendChild(el)
      }
    }

    // 恢复尺寸
    if (layout.sizes) {
      for (const [wid, size] of Object.entries(layout.sizes)) {
        const el = grid.querySelector(`[data-widget-id="${wid}"]`) as HTMLElement
        if (el) {
          if (size.width) { el.style.width = size.width; el.style.gridColumn = 'auto' }
          if (size.height) { el.style.height = size.height; el.style.minHeight = size.height }
        }
      }
    }
  } catch { /* noop */ }
}

function toggleEditMode() {
  editMode.value = !editMode.value
  if (editMode.value) {
    ui.toast('进入编辑模式 — 拖拽移动，右下角缩放', 'info')
    nextTick(() => initDragAndResize())
  } else {
    saveLayoutToStorage()
    ui.toast('布局已保存', 'success')
    cleanupDragAndResize()
  }
}

function initDragAndResize() {
  const grid = document.getElementById('dashGrid')
  if (!grid) return
  grid.addEventListener('dragstart', onDragStart)
  grid.addEventListener('dragend', onDragEnd)
  grid.addEventListener('dragover', onDragOver)
  grid.addEventListener('drop', onDrop)
  document.addEventListener('mousedown', onResizeMouseDown)
}

function cleanupDragAndResize() {
  const grid = document.getElementById('dashGrid')
  if (!grid) return
  grid.removeEventListener('dragstart', onDragStart)
  grid.removeEventListener('dragend', onDragEnd)
  grid.removeEventListener('dragover', onDragOver)
  grid.removeEventListener('drop', onDrop)
  document.removeEventListener('mousedown', onResizeMouseDown)
}

function onDragStart(e: DragEvent) {
  const dw = (e.target as HTMLElement).closest('.dw') as HTMLElement
  if (!dw || !editMode.value) return
  dragSrc = dw
  dw.classList.add('dragging')
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}

function onDragEnd(e: DragEvent) {
  const dw = (e.target as HTMLElement).closest('.dw') as HTMLElement
  if (!dw) return
  dw.classList.remove('dragging')
  document.querySelectorAll('.dw').forEach(d => d.classList.remove('drop-target'))
  dragSrc = null
}

function onDragOver(e: DragEvent) {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  const dw = (e.target as HTMLElement).closest('.dw') as HTMLElement
  if (dw && dw !== dragSrc && editMode.value) {
    document.querySelectorAll('.dw').forEach(d => d.classList.remove('drop-target'))
    dw.classList.add('drop-target')
  }
}

function onDrop(e: DragEvent) {
  e.preventDefault()
  const target = (e.target as HTMLElement).closest('.dw') as HTMLElement
  if (!target || target === dragSrc || !editMode.value || !dragSrc) return
  const grid = document.getElementById('dashGrid')
  if (!grid) return
  const nodes = [...grid.children]
  const si = nodes.indexOf(dragSrc), ti = nodes.indexOf(target)
  if (si < ti) grid.insertBefore(dragSrc, target.nextSibling)
  else grid.insertBefore(dragSrc, target)
  document.querySelectorAll('.dw').forEach(d => d.classList.remove('drop-target'))
  ui.toast('卡片位置已调整', 'success')
}

function onResizeMouseDown(e: MouseEvent) {
  const rh = (e.target as HTMLElement).closest('.dw-resize-handle') as HTMLElement
  if (!rh || !editMode.value) return
  e.preventDefault()
  const dw = rh.closest('.dw') as HTMLElement
  const startX = e.clientX, startY = e.clientY
  const startW = dw.offsetWidth, startH = dw.offsetHeight

  function onMove(ev: MouseEvent) {
    const dx = ev.clientX - startX, dy = ev.clientY - startY
    const newW = Math.max(180, startW + dx)
    const newH = Math.max(100, startH + dy)
    dw.style.width = newW + 'px'
    dw.style.height = newH + 'px'
    dw.style.minHeight = newH + 'px'
    dw.style.gridColumn = 'auto'
    if (dw.id === 'dw-clock') {
      const cal = document.getElementById('spaceCal')
      if (cal) {
        const shouldShow = newW >= 240 && newH >= 200
        cal.classList.toggle('show', shouldShow)
      }
    }
  }
  function onUp() {
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', onUp)
    ui.toast('卡片大小已调整', 'success')
  }
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
}

// ── 时钟卡片日历 ──
let clockResizeObserver: ResizeObserver | null = null

function initClockObserver() {
  const dw0 = document.getElementById('dw-clock')
  const cal = document.getElementById('spaceCal')
  if (!dw0 || !cal || !window.ResizeObserver) return
  clockResizeObserver = new ResizeObserver(() => {
    const show = dw0.offsetWidth >= 240 && dw0.offsetHeight >= 200
    cal.classList.toggle('show', show)
  })
  clockResizeObserver.observe(dw0)
  const show = dw0.offsetWidth >= 240 && dw0.offsetHeight >= 200
  cal.classList.toggle('show', show)
}

// ── 快捷入口 ──
type QuickLink = { icon: string; label: string; bg: string; url?: string; route?: string; favicon?: string }
const defaultQuickLinks: QuickLink[] = [
  { icon: '🤖', label: 'ChatGPT', bg: 'rgba(16,163,127,.18)', url: 'https://chat.openai.com' },
  { icon: '✦', label: 'Claude', bg: 'rgba(204,120,92,.18)', url: 'https://claude.ai' },
  { icon: '🔍', label: 'DeepSeek', bg: 'var(--bld)', url: 'https://chat.deepseek.com' },
  { icon: '💻', label: 'Cursor', bg: 'rgba(30,30,46,.9)', url: 'https://cursor.sh' },
  { icon: '📝', label: '笔记', bg: 'var(--ad)', route: '/notes' },
  { icon: '🔑', label: 'API管理', bg: 'var(--gd)', route: '/profile?tab=api' },
  { icon: '💰', label: '钱包', bg: 'var(--pld)', route: '/profile?tab=wallet' },
]
const quickLinks = ref<QuickLink[]>([...defaultQuickLinks])

// 从 localStorage 恢复快捷入口数据
function loadQuickLinksFromStorage() {
  try {
    const stored = localStorage.getItem('kapibala.space.quickLinks')
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed) && parsed.length > 0) {
        quickLinks.value = parsed
      }
    }
  } catch { /* noop */ }
}

function saveQuickLinksToStorage() {
  localStorage.setItem('kapibala.space.quickLinks', JSON.stringify(quickLinks.value))
}

function handleQuickLink(ql: QuickLink) {
  if (ql.url) {
    window.open(ql.url, '_blank', 'noopener,noreferrer')
  } else if (ql.route) {
    router.push(ql.route)
  }
}

// ── 自定义添加快捷入口 ──
const showAddPanel = ref(false)
const addUrl = ref('')
const addName = ref('')
const addIconMode = ref<'online' | 'color' | 'upload'>('online')
const addFetchingIcon = ref(false)
const addFaviconUrl = ref('')
const addSelectedColor = ref('#f59e0b')
const addOnlineIcons = ref<string[]>([])

const colorOptions = ['#f59e0b', '#ef4444', '#3b82f6', '#10b981', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316']

function extractDomain(url: string): string {
  try {
    const u = new URL(url.startsWith('http') ? url : 'https://' + url)
    return u.hostname
  } catch { return '' }
}

async function fetchSiteInfo() {
  const domain = extractDomain(addUrl.value)
  if (!domain) return
  addFetchingIcon.value = true
  addFaviconUrl.value = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`
  addOnlineIcons.value = [
    `https://www.google.com/s2/favicons?domain=${domain}&sz=64`,
    `https://favicon.im/${domain}`,
    `https://icons.duckduckgo.com/ip3/${domain}.ico`,
    `https://${domain}/favicon.ico`,
  ]
  if (!addName.value) {
    const parts = domain.replace('www.', '').split('.')
    addName.value = parts[0].charAt(0).toUpperCase() + parts[0].slice(1)
  }
  addFetchingIcon.value = false
}

function selectOnlineIcon(url: string) {
  addFaviconUrl.value = url
}

function confirmAddQuickLink() {
  if (!addUrl.value.trim() || !addName.value.trim()) {
    ui.toast('请填写链接和名称', 'warning')
    return
  }
  const fullUrl = addUrl.value.startsWith('http') ? addUrl.value : 'https://' + addUrl.value
  const newLink: QuickLink = {
    icon: '',
    label: addName.value.trim(),
    bg: addIconMode.value === 'color' ? addSelectedColor.value : 'var(--s2)',
    url: fullUrl,
    favicon: addIconMode.value === 'online' ? addFaviconUrl.value : undefined,
  }
  if (editingQlIndex.value !== null) {
    // 编辑模式：替换原有项
    quickLinks.value[editingQlIndex.value] = newLink
    ui.toast('快捷入口已更新', 'success')
  } else {
    quickLinks.value.push(newLink)
    ui.toast('快捷入口已添加', 'success')
  }
  saveQuickLinksToStorage()
  resetAddPanel()
}

function resetAddPanel() {
  showAddPanel.value = false
  addUrl.value = ''
  addName.value = ''
  addFaviconUrl.value = ''
  addOnlineIcons.value = []
  addIconMode.value = 'online'
  editingQlIndex.value = null
}

function removeQuickLink(index: number) {
  quickLinks.value.splice(index, 1)
  saveQuickLinksToStorage()
  ui.toast('已移除', 'info')
}

// ── 快捷入口右键菜单 ──
const qlCtxMenu = ref<{ show: boolean; x: number; y: number; index: number }>({ show: false, x: 0, y: 0, index: -1 })

function showQlContextMenu(index: number, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  qlCtxMenu.value = { show: true, x: event.clientX, y: event.clientY, index }
  // 点击其他地方关闭菜单
  const close = () => { qlCtxMenu.value.show = false; document.removeEventListener('click', close) }
  setTimeout(() => document.addEventListener('click', close), 0)
}

function qlCtxEdit() {
  const idx = qlCtxMenu.value.index
  const ql = quickLinks.value[idx]
  if (!ql) return
  qlCtxMenu.value.show = false
  // 用添加面板来编辑，预填数据
  addUrl.value = ql.url || ql.route || ''
  addName.value = ql.label
  addFaviconUrl.value = ql.favicon || ''
  addIconMode.value = ql.favicon ? 'online' : 'color'
  if (!ql.favicon && ql.bg && ql.bg.startsWith('#')) addSelectedColor.value = ql.bg
  editingQlIndex.value = idx
  showAddPanel.value = true
  if (ql.url) fetchSiteInfo()
}

function qlCtxDelete() {
  removeQuickLink(qlCtxMenu.value.index)
  qlCtxMenu.value.show = false
}

// ── 编辑模式下的快捷入口索引 ──
const editingQlIndex = ref<number | null>(null)

// ── 最近文档（用户笔记） ──
interface RecentDoc {
  id: string
  icon: string
  title: string
  time: string
}
const recentDocs = ref<RecentDoc[]>([])
const recentDocsLoading = ref(false)

function formatRelativeTime(value?: string) {
  if (!value) return '刚刚'
  const ts = new Date(value).getTime()
  if (Number.isNaN(ts)) return '刚刚'
  const diff = Date.now() - ts
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))}分钟前`
  if (diff < day) return `${Math.max(1, Math.round(diff / hour))}小时前`
  if (diff < 7 * day) return `${Math.max(1, Math.round(diff / day))}天前`
  return new Date(value).toLocaleDateString('zh-CN')
}

async function loadRecentDocs() {
  if (!auth.isLoggedIn) return
  recentDocsLoading.value = true
  try {
    const notes = await NoteApi.list()
    // 按更新时间降序排列，取前6条
    const sorted = (notes || []).sort((a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    ).slice(0, 6)
    recentDocs.value = sorted.map((note: Note) => ({
      id: note.id,
      icon: note.pinned ? '📌' : '🗒️',
      title: note.title || '无标题笔记',
      time: formatRelativeTime(note.updatedAt),
    }))
  } catch {
    // 静默失败，保持空列表
  } finally {
    recentDocsLoading.value = false
  }
}

// ── 学习进度（真实数据） ──
interface LearningProgressItem {
  id: string
  label: string
  pct: number
  color: string
}
const learningProgress = ref<LearningProgressItem[]>([])
const learningLoading = ref(false)

const trackColors = ['var(--amber)', 'var(--teal)', 'var(--blue)', 'var(--purple)', 'var(--green)', 'var(--red)']

async function loadLearningProgress() {
  if (!auth.isLoggedIn) return
  learningLoading.value = true
  try {
    const tracks = await LearnApi.tracks()
    learningProgress.value = (tracks || []).slice(0, 6).map((track: LearnTrack, idx: number) => ({
      id: track.id,
      label: track.title || '未命名路径',
      pct: Math.round((track.progress || 0) * 100),
      color: track.color || trackColors[idx % trackColors.length]
    }))
  } catch {
    // 静默失败
  } finally {
    learningLoading.value = false
  }
}

// ── 本周数据（真实值） ──
interface WeekStat {
  num: string
  label: string
  color: string
}
const weekStats = ref<WeekStat[]>([
  { num: '--', label: '帖子总浏览', color: 'var(--al)' },
  { num: '--', label: '收到点赞', color: 'var(--green)' },
  { num: '--', label: '笔记数量', color: 'var(--blue)' },
  { num: '--', label: '粉丝数', color: 'var(--teal)' },
])
const weekStatsLoading = ref(false)

function formatCompactStat(value?: number) {
  const num = Number(value || 0)
  const formatUnit = (base: number, suffix: 'K' | 'M') => `${base.toFixed(base >= 100 ? 0 : 1).replace(/\.0$/, '')}${suffix}`
  if (num >= 1_000_000) return formatUnit(num / 1_000_000, 'M')
  if (num >= 1_000) return formatUnit(num / 1_000, 'K')
  return `${Math.round(num)}`
}

async function loadWeekStats() {
  if (!auth.isLoggedIn) return
  weekStatsLoading.value = true
  try {
    const stats: ProfileCenterStats = await UserApi.stats()
    weekStats.value = [
      { num: formatCompactStat(stats.views), label: '帖子总浏览', color: 'var(--al)' },
      { num: formatCompactStat(stats.likes), label: '收到点赞', color: 'var(--green)' },
      { num: formatCompactStat(stats.notes), label: '笔记数量', color: 'var(--blue)' },
      { num: formatCompactStat(stats.followers), label: '粉丝数', color: 'var(--teal)' },
    ]
  } catch {
    // 静默失败
  } finally {
    weekStatsLoading.value = false
  }
}

// ── Token 消耗趋势（真实数据） ──
const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function apiProviderLabel(provider?: string) {
  const val = String(provider || '').toLowerCase()
  if (val.includes('deepseek')) return 'DeepSeek'
  if (val.includes('anthropic')) return 'Anthropic'
  if (val.includes('openai')) return 'OpenAI'
  if (val.includes('google') || val.includes('gemini')) return 'Google'
  if (val.includes('qwen') || val.includes('通义')) return '通义千问'
  if (val.includes('kapibala')) return 'Kapibala'
  return provider || '其他'
}

async function loadTokenData() {
  if (!auth.isLoggedIn) return
  tokenDataLoading.value = true
  try {
    const usage: AiUsageOverview = await WalletApi.aiUsage(7)
    const daily = usage.daily || []
    const today = new Date()

    // 构建最近7天的数据
    const result: TokenDayData[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      const dateStr = d.toISOString().split('T')[0]
      const dayOfWeek = d.getDay()
      const dayLabel = i === 0 ? '今天' : dayNames[dayOfWeek]

      const found = daily.find(item => item.date === dateStr)
      result.push({
        day: dayLabel,
        val: found ? found.tokens : 0,
        model: '',
        cny: found ? found.costCny : 0
      })
    }

    // 找出主力模型
    const topProvider = (usage.providerStats || []).sort((a, b) => b.tokens - a.tokens)[0]
    const mainModel = topProvider ? apiProviderLabel(topProvider.provider) : ''
    result.forEach(r => { if (!r.model) r.model = mainModel })

    tokenData.value = result
  } catch {
    // 静默失败，保持空数据
    tokenData.value = []
  } finally {
    tokenDataLoading.value = false
  }
}

// ── 日历 ──
const calYear = ref(new Date().getFullYear())
const calMonth = ref(new Date().getMonth())
const calTitle = computed(() => `${calYear.value}年${calMonth.value + 1}月`)

interface CalDay { day: number; isToday: boolean; isOtherMonth: boolean; hType?: 'holiday' | 'workday' }

const calDays = computed((): CalDay[] => {
  const today = new Date()
  const y = calYear.value, m = calMonth.value
  const firstDow = new Date(y, m, 1).getDay()
  const offset = firstDow === 0 ? 6 : firstDow - 1
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const daysInPrev = new Date(y, m, 0).getDate()
  const cells: CalDay[] = []
  for (let i = offset - 1; i >= 0; i--) cells.push({ day: daysInPrev - i, isToday: false, isOtherMonth: true })
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${y}-${m + 1}-${d}`
    const isToday = y === today.getFullYear() && m === today.getMonth() && d === today.getDate()
    const hType = cnHolidays[key]
    cells.push({ day: d, isToday, isOtherMonth: false, hType })
  }
  const remaining = 35 - cells.length
  for (let d = 1; d <= Math.max(0, remaining); d++) cells.push({ day: d, isToday: false, isOtherMonth: true })
  return cells
})

function calNav(dir: number) {
  let m = calMonth.value + dir
  let y = calYear.value
  if (m < 0) { m = 11; y-- }
  if (m > 11) { m = 0; y++ }
  calMonth.value = m
  calYear.value = y
}

// ── 数据加载 ──
async function loadAllData() {
  await Promise.allSettled([
    loadRecentDocs(),
    loadLearningProgress(),
    loadWeekStats(),
    loadTokenData()
  ])
}

onMounted(() => {
  updateClock()
  clockTimer = setInterval(updateClock, 1000)
  loadTodosFromStorage()
  loadQuickLinksFromStorage()
  todos.value.forEach(t => { if (t.time && !t.done) scheduleReminder(t) })
  nextTick(() => {
    restoreLayoutFromStorage()
    initClockObserver()
  })
  requestNotificationPermission()
  loadAllData()
})

onUnmounted(() => {
  clearInterval(clockTimer)
  reminderTimers.forEach(timer => clearTimeout(timer))
  reminderTimers.clear()
  if (clockResizeObserver) clockResizeObserver.disconnect()
  cleanupDragAndResize()
  if (globalReminderTimer) clearTimeout(globalReminderTimer)
})
</script>

<template>
  <div id="page-space" class="page on" style="flex-direction:column; overflow:hidden">
    <!-- 右下角站内提醒通知 -->
    <Transition name="greminder">
      <div v-if="globalReminder.show" class="global-reminder">
        <div class="gr-icon-wrap">
          <div class="gr-icon">⏰</div>
        </div>
        <div class="gr-body">
          <div class="gr-title">待办提醒</div>
          <div class="gr-text">{{ globalReminder.text }}</div>
          <div class="gr-time" v-if="globalReminder.time">设定时间：{{ globalReminder.time }}</div>
        </div>
        <button class="gr-close" @click="dismissReminder">✕</button>
        <div class="gr-progress"></div>
      </div>
    </Transition>

    <div class="space-scr" :class="{ 'edit-mode': editMode }">
      <div class="dash-wrap">
        <!-- 欢迎栏 -->
        <div class="dash-hd">
          <div class="dash-avatar">🐾</div>
          <div>
            <div class="dash-greeting">欢迎回来，{{ auth.user?.nickname || 'Kapy 同学' }}</div>
            <div class="dash-sub">愿你以渺小启程，以伟大结尾</div>
          </div>
          <button class="dash-edit-btn" :class="{ active: editMode }" @click="toggleEditMode">
            {{ editMode ? '完成编辑' : '编辑布局' }}
          </button>
        </div>

        <!-- 12列仪表盘网格 -->
        <div class="dash-grid" id="dashGrid">
          <!-- 卡片0：时钟 -->
          <div class="dw dw-3" id="dw-clock" data-widget-id="clock" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh"><span class="wi">🕐</span><span class="wt">当前时间</span></div>
            <div class="clk">{{ clockTime }}</div>
            <div class="clk-d">{{ clockDate }}</div>
              <div class="space-cal" id="spaceCal">
                <div class="sc-hd">
                  <button class="sc-nav" @click="calNav(-1)">‹</button>
                  <span class="sc-title">{{ calTitle }}</span>
                  <button class="sc-nav" @click="calNav(1)">›</button>
                </div>
                <div class="sc-grid">
                  <div v-for="dow in ['一','二','三','四','五','六','日']" :key="dow" class="sc-dow">{{ dow }}</div>
                  <div v-for="(cell, i) in calDays" :key="i" class="sc-day"
                    :class="{ today: cell.isToday, 'other-month': cell.isOtherMonth, holiday: cell.hType === 'holiday', workday: cell.hType === 'workday' }">
                    {{ cell.day }}
                    <div v-if="cell.hType === 'holiday' && !cell.isOtherMonth" class="sc-badge">休</div>
                    <div v-if="cell.hType === 'workday' && !cell.isOtherMonth" class="sc-badge">调</div>
                  </div>
                </div>
              </div>
          </div>

          <!-- 卡片1：快捷入口 -->
          <div class="dw dw-4" data-widget-id="quicklinks" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh"><span class="wi">⚡</span><span class="wt">快捷入口</span></div>
            <div class="ql-grid">
              <div v-for="(ql, idx) in quickLinks" :key="ql.label + idx" class="ql" @click="handleQuickLink(ql)" @contextmenu.prevent="showQlContextMenu(idx, $event)">
                <div class="ql-ico" :style="{ background: ql.bg }">
                  <img v-if="ql.favicon" :src="ql.favicon" class="ql-favicon" @error="($event.target as HTMLImageElement).style.display='none'" />
                  <span v-else>{{ ql.icon }}</span>
                </div>
                {{ ql.label }}
              </div>
              <div class="ql ql-add" @click="showAddPanel = true">
                <div class="ql-ico" style="background:var(--s2); border:1px dashed var(--bd2)">＋</div>
                添加
              </div>
            </div>
          </div>

          <!-- 卡片2：本周数据（真实） -->
          <div class="dw dw-5" data-widget-id="weekstats" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh">
              <span class="wi">📊</span><span class="wt">数据概览</span>
              <span v-if="weekStatsLoading" class="wt-loading">加载中...</span>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px">
              <div v-for="s in weekStats" :key="s.label" class="ms-card">
                <div class="ms-num" :style="{ color: s.color }">{{ s.num }}</div>
                <div class="ms-lbl">{{ s.label }}</div>
              </div>
            </div>
          </div>

          <!-- 卡片3：待办清单 -->
          <div class="dw dw-4" data-widget-id="todos" :draggable="editMode" style="position:relative">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh">
              <span class="wi">✅</span><span class="wt">待办清单</span>
              <button class="btn btn-g btn-xs" style="margin-left:auto" @click.stop="showTodoModal = true">＋ 新建</button>
            </div>
            <div id="goalList">
              <div v-if="todos.length === 0" class="empty-hint">暂无待办事项，点击"新建"添加</div>
              <div v-for="todo in todos" :key="todo.id" class="tdo">
                <div class="tdc" :class="{ ck: todo.done }" @click="toggleTodo(todo.id)">{{ todo.done ? '✓' : '' }}</div>
                <span class="tdt" :class="{ ck: todo.done }">{{ todo.text }}</span>
                <template v-if="editingReminderId === todo.id">
                  <div class="reminder-editor" @click.stop>
                    <input class="reminder-editor-input" type="time" v-model="editingReminderTime"
                      @keydown.enter="saveReminder()" @keydown.escape="cancelReminderEdit()" />
                    <button class="reminder-editor-ok" @click="saveReminder()">✓</button>
                    <button class="reminder-editor-cancel" @click="cancelReminderEdit()">✕</button>
                  </div>
                </template>
                <template v-else>
                  <span v-if="todo.time && !todo.done" class="tdo-time" @click="openReminderEditor(todo, $event)">⏰ {{ todo.time }}</span>
                  <span v-if="!todo.time && !todo.done" class="tdo-add-time" @click="openReminderEditor(todo, $event)" title="添加提醒">🔔</span>
                </template>
                <span class="tdo-del" @click.stop="removeTodo(todo.id)" title="删除">✕</span>
              </div>
            </div>
            <Transition name="flower">
              <div v-if="allDone && todos.length > 0" :key="'flower-done'" class="flower">
                <span class="flower-icon">🌸</span>
                <span>今日目标全部完成！</span>
              </div>
            </Transition>

            <!-- 新建待办模态框 -->
            <Transition name="sp-modal">
              <div v-if="showTodoModal" class="sp-todo-modal">
                <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:10px">新建日程</div>
                <input class="fi" v-model="newTodoText" placeholder="待办事项..." style="margin-bottom:8px" @keydown.enter="addTodo()" />
                <label class="fl" style="margin-top:0; font-size:11px; color:var(--tx3)">提醒时间（可选）</label>
                <input class="fi" type="time" v-model="newTodoTime" style="margin-bottom:10px" />
                <div style="display:flex; gap:6px; justify-content:flex-end">
                  <button class="btn btn-g btn-xs" @click="showTodoModal = false">取消</button>
                  <button class="btn btn-p btn-xs" @click="addTodo()">添加</button>
                </div>
              </div>
            </Transition>


          </div>

          <!-- 卡片4：最近文档（用户笔记） -->
          <div class="dw dw-8" data-widget-id="recentdocs" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh">
              <span class="wi">📄</span><span class="wt">最近文档</span>
              <span v-if="recentDocsLoading" class="wt-loading">加载中...</span>
            </div>
            <div>
              <div v-if="recentDocs.length === 0 && !recentDocsLoading" class="empty-hint">
                {{ auth.isLoggedIn ? '暂无笔记，去笔记区创建一篇吧' : '登录后查看你的笔记' }}
              </div>
              <div v-for="doc in recentDocs" :key="doc.id" class="drow" @click="router.push(`/notes/${doc.id}`)">
                <span>{{ doc.icon }}</span>
                <span class="dr-t">{{ doc.title }}</span>
                <span class="dr-m">{{ doc.time }}</span>
              </div>
            </div>
          </div>

          <!-- 卡片5：学习进度（真实数据） -->
          <div class="dw dw-6" data-widget-id="learning" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh">
              <span class="wi">📈</span><span class="wt">学习进度</span>
              <span v-if="learningLoading" class="wt-loading">加载中...</span>
            </div>
            <div>
              <div v-if="learningProgress.length === 0 && !learningLoading" class="empty-hint">
                {{ auth.isLoggedIn ? '暂无学习路径，点击"新建目标"开始' : '登录后查看学习进度' }}
              </div>
              <div v-for="p in learningProgress" :key="p.id" class="prw" @click="router.push(`/learn?track=${p.id}`)">
                <span class="prl">{{ p.label }}</span>
                <div class="prb"><div class="prf" :style="{ width: p.pct + '%', background: p.color }"></div></div>
                <span class="prp">{{ p.pct }}%</span>
              </div>
            </div>
            <button class="btn btn-g btn-xs" style="margin-top:9px" @click="router.push('/learn')">查看完整路径 →</button>
          </div>

          <!-- 卡片6：Token 消耗趋势（真实数据） -->
          <div class="dw dw-12" data-widget-id="tokens" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <svg v-if="editMode" class="dw-resize-handle" fill="none" viewBox="0 0 14 14"><path d="M13 1L1 13M13 6L13 13L6 13" stroke="var(--amber)" stroke-linecap="round" stroke-width="1.5"/></svg>
            <div class="wh">
              <span class="wi">⚡</span>
              <span class="wt">Token 消耗趋势（近7天）</span>
              <span v-if="tokenDataLoading" class="wt-loading">加载中...</span>

            </div>
            <div v-if="tokenData.length === 0 && !tokenDataLoading" class="empty-hint" style="padding:20px 0">
              {{ auth.isLoggedIn ? '暂无 Token 消耗记录' : '登录后查看消耗数据' }}
            </div>
            <template v-else>
              <div class="token-chart">
                <div v-for="(d, i) in tokenData" :key="d.day" class="sp-bar-wrap"
                  @mouseenter="hoveredBar = i" @mouseleave="hoveredBar = null">
                  <div class="sp-bar" :style="{
                    height: Math.max(6, Math.round((d.val / maxToken) * 56)) + 'px',
                    background: i === tokenData.length - 1 ? 'var(--amber)' : 'var(--ad)',
                    opacity: hoveredBar === i ? '0.75' : '1'
                  }"></div>
                  <div class="sp-lbl" :class="{ active: hoveredBar === i }">
                    <template v-if="hoveredBar === i">
                      <span class="sp-lbl-day">{{ d.day }}</span>
                      <span class="sp-lbl-tok">{{ (d.val / 1000).toFixed(1) }}K</span>
                      <span class="sp-lbl-cny">¥{{ d.cny.toFixed(3) }}</span>
                    </template>
                    <template v-else>{{ d.day }}</template>
                  </div>
                </div>
              </div>
              <div class="token-summary">
                <span>总计：<strong>{{ tokenData.reduce((s,d) => s+d.val, 0).toLocaleString() }}</strong> tokens</span>
                <span>日均：<strong>{{ Math.round(tokenData.reduce((s,d) => s+d.val, 0) / Math.max(1, tokenData.length)).toLocaleString() }}</strong> tokens</span>
                <span>费用：<strong>¥{{ tokenData.reduce((s,d) => s+d.cny, 0).toFixed(3) }}</strong></span>
                <span v-if="tokenData.some(d => d.model)" style="margin-left:auto; color:var(--amber)">⚡ {{ tokenData.find(d => d.model)?.model }} 主力</span>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 快捷入口右键菜单 -->
    <Teleport to="body">
      <Transition name="ql-ctx">
        <div v-if="qlCtxMenu.show" class="ql-ctx-menu"
          :style="{ left: qlCtxMenu.x + 'px', top: qlCtxMenu.y + 'px' }">
          <div class="ql-ctx-item" @click="qlCtxEdit()">
            <span class="ql-ctx-icon">✏️</span>编辑
          </div>
          <div class="ql-ctx-divider"></div>
          <div class="ql-ctx-item ql-ctx-danger" @click="qlCtxDelete()">
            <span class="ql-ctx-icon">🗑️</span>删除
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 自定义添加快捷入口面板 -->
    <Transition name="add-panel">
      <div v-if="showAddPanel" class="add-panel-overlay" @click.self="resetAddPanel">
        <div class="add-panel">
          <div class="add-panel-hd">
            <span class="add-panel-back" @click="resetAddPanel">‹</span>
            <span class="add-panel-title">{{ editingQlIndex !== null ? '编辑快捷入口' : '自定义添加' }}</span>
            <button class="add-panel-done" @click="confirmAddQuickLink">完成</button>
          </div>

          <!-- URL 输入 -->
          <div class="add-field">
            <input class="add-input" v-model="addUrl" placeholder="https://example.com"
              @blur="fetchSiteInfo()" @keydown.enter="fetchSiteInfo()" />

          </div>

          <!-- 名称输入 -->
          <div class="add-field">
            <div class="add-name-row">
              <img v-if="addFaviconUrl" :src="addFaviconUrl" class="add-name-icon" @error="addFaviconUrl = ''" />
              <span v-else class="add-name-icon-placeholder">🌐</span>
              <input class="add-input add-name-input" v-model="addName" placeholder="网站名称" />
            </div>
          </div>

          <!-- 图标选择 -->
          <div class="add-icon-tabs">
            <button :class="{ active: addIconMode === 'online' }" @click="addIconMode = 'online'">在线图标</button>
            <button :class="{ active: addIconMode === 'color' }" @click="addIconMode = 'color'">纯色图标</button>
          </div>

          <div v-if="addIconMode === 'online'" class="add-icon-grid">
            <div v-for="ico in addOnlineIcons" :key="ico" class="add-icon-item"
              :class="{ selected: addFaviconUrl === ico }" @click="selectOnlineIcon(ico)">
              <img :src="ico" @error="($event.target as HTMLImageElement).parentElement!.style.display='none'" />
            </div>
            <div v-if="addOnlineIcons.length === 0" class="add-icon-hint">输入链接后自动获取图标</div>
          </div>

          <div v-if="addIconMode === 'color'" class="add-color-grid">
            <div v-for="c in colorOptions" :key="c" class="add-color-item"
              :class="{ selected: addSelectedColor === c }"
              :style="{ background: c }" @click="addSelectedColor = c">
              <span v-if="addName">{{ addName.charAt(0) }}</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* ── 右下角全局提醒通知 ── */
.global-reminder {
  position: fixed; bottom: 24px; right: 24px; z-index: 9999;
  display: flex; align-items: flex-start; gap: 12px;
  background: linear-gradient(135deg, rgba(24,22,20,.98), rgba(32,28,24,.98));
  border: 1.5px solid rgba(245,158,11,.4); border-radius: 14px;
  padding: 16px 18px; min-width: 320px; max-width: 420px;
  box-shadow: 0 8px 32px rgba(0,0,0,.5), 0 0 20px rgba(245,158,11,.08);
  backdrop-filter: blur(16px); overflow: hidden;
}
.gr-icon-wrap { flex-shrink: 0; }
.gr-icon {
  font-size: 24px; width: 42px; height: 42px;
  background: rgba(245,158,11,.12); border-radius: 11px;
  display: flex; align-items: center; justify-content: center;
  animation: grPulse 1.5s ease-in-out infinite;
}
@keyframes grPulse {
  0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(245,158,11,.3); }
  50% { transform: scale(1.06); box-shadow: 0 0 0 8px rgba(245,158,11,0); }
}
.gr-body { flex: 1; min-width: 0; }
.gr-title { font-size: 14px; font-weight: 600; color: var(--amber); margin-bottom: 6px; }
.gr-text { font-size: 13px; color: var(--tx); line-height: 1.5; }
.gr-time { font-size: 11px; color: var(--tx3); margin-top: 6px; }
.gr-close {
  position: absolute; top: 10px; right: 12px;
  background: none; border: none; color: var(--tx3); font-size: 14px;
  cursor: pointer; padding: 2px 4px; border-radius: 4px; transition: all .15s;
}
.gr-close:hover { color: var(--tx); background: var(--s2); }
.gr-progress {
  position: absolute; bottom: 0; left: 0; height: 3px;
  background: linear-gradient(90deg, var(--amber), #f59e0b88);
  border-radius: 0 0 14px 14px; animation: grCountdown 10s linear forwards;
}
@keyframes grCountdown { from { width: 100%; } to { width: 0%; } }
.greminder-enter-active { animation: grIn .35s ease; }
.greminder-leave-active { animation: grOut .25s ease; }
@keyframes grIn { from { opacity: 0; transform: translateY(20px) scale(0.95); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes grOut { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(20px) scale(0.95); } }

/* ── 基础布局 ── */
.space-scr { flex: 1; overflow-y: auto; }
.dash-wrap { padding: 20px 22px 32px; transition: background .2s; }
.dash-hd { display: flex; align-items: center; gap: 14px; margin-bottom: 20px; }
.dash-avatar {
  width: 38px; height: 38px; border-radius: 9px;
  background: linear-gradient(135deg, var(--amber), #c46a2a);
  display: flex; align-items: center; justify-content: center;
  font-size: 20px; flex-shrink: 0;
}
.dash-greeting { font-size: 17px; font-weight: 500; color: var(--tx); margin-bottom: 1px; }
.dash-sub { font-size: 12px; color: var(--tx3); }

.dash-edit-btn {
  margin-left: auto; padding: 6px 14px; border-radius: 8px;
  border: 1px solid var(--bd2); background: var(--s1);
  color: var(--tx2); font-size: 12px; cursor: pointer;
  transition: all .2s; white-space: nowrap;
}
.dash-edit-btn:hover { border-color: var(--amber); color: var(--amber); }
.dash-edit-btn.active { background: var(--amber); color: #1a0e00; border-color: var(--amber); font-weight: 600; }

/* ── 编辑模式 ── */
.space-scr.edit-mode .dash-wrap {
  background-image: radial-gradient(circle, rgba(212,132,74,.35) 1px, transparent 1px);
  background-size: 22px 22px;
}
.space-scr.edit-mode .dw { border: 1.5px dashed var(--amber) !important; cursor: grab; }
.space-scr.edit-mode .dw:active { cursor: grabbing; }

.dw-drag-handle {
  display: none; position: absolute; top: 8px; right: 10px;
  color: var(--amber); font-size: 11px; letter-spacing: 2px;
  cursor: grab; z-index: 10; user-select: none;
}
.space-scr.edit-mode .dw-drag-handle { display: block; }

.dw-resize-handle {
  position: absolute; bottom: 4px; right: 4px;
  width: 14px; height: 14px; cursor: nwse-resize;
  opacity: 0; transition: opacity .15s; z-index: 10;
}
.space-scr.edit-mode .dw-resize-handle { opacity: .7; }

.dw.dragging { opacity: .5; border-color: var(--amber) !important; }
.dw.drop-target { border-color: var(--amber) !important; background: var(--ad); }

/* ── 12列网格 ── */
.dash-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: 12px; }
.dw {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 14px;
  padding: 14px 16px; position: relative; transition: border-color .15s; overflow: visible;
}
.dw:hover { border-color: var(--bd2); }
.dw-3 { grid-column: span 3; }
.dw-4 { grid-column: span 4; }
.dw-5 { grid-column: span 5; }
.dw-6 { grid-column: span 6; }
.dw-8 { grid-column: span 8; }
.dw-12 { grid-column: span 12; }
.wh { display: flex; align-items: center; gap: 7px; margin-bottom: 12px; }
.wi { font-size: 14px; }
.wt { font-size: 12px; font-weight: 600; color: var(--tx); }
.wt-loading { font-size: 10px; color: var(--tx3); margin-left: 4px; animation: pulse 1.5s ease-in-out infinite; }
@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }

/* ── 时钟 ── */
.clk { font-size: 28px; font-weight: 700; color: var(--tx); font-variant-numeric: tabular-nums; letter-spacing: .02em; }
.clk-d { font-size: 11px; color: var(--tx3); margin-top: 4px; }

/* ── 快捷入口 ── */
.ql-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.ql {
  display: flex; flex-direction: column; align-items: center; gap: 5px;
  padding: 8px 4px; border-radius: 8px; cursor: pointer; font-size: 10px;
  color: var(--tx2); transition: all .15s;
}
.ql:hover { background: var(--s2); color: var(--tx); transform: translateY(-1px); }
.ql-ico {
  width: 32px; height: 32px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  font-size: 16px; transition: transform .15s; overflow: hidden;
}
.ql:hover .ql-ico { transform: scale(1.08); }
.ql-favicon { width: 20px; height: 20px; object-fit: contain; }
.ql-add { color: var(--tx3); }

/* ── 数据卡 ── */
.ms-card { background: var(--s2); border-radius: 8px; padding: 10px 12px; }
.ms-num { font-size: 18px; font-weight: 700; margin-bottom: 3px; }
.ms-lbl { font-size: 10px; color: var(--tx3); }

/* ── 待办 ── */
.tdo { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: .5px solid var(--bd); cursor: pointer; }
.tdo:first-child { border-top: none; }
.tdc {
  width: 16px; height: 16px; border-radius: 5px; border: 1.5px solid var(--bd2);
  display: flex; align-items: center; justify-content: center; font-size: 9px;
  color: var(--teal); flex-shrink: 0; transition: all .12s;
}
.tdc.ck { background: var(--teal); border-color: var(--teal); color: #fff; }
.tdt { font-size: 12px; color: var(--tx2); flex: 1; }
.tdt.ck { text-decoration: line-through; color: var(--tx3); }
.tdo-time {
  font-size: 10px; color: var(--amber); white-space: nowrap;
  background: rgba(245,158,11,.1); padding: 2px 6px; border-radius: 4px;
  cursor: pointer; transition: all .15s;
}
.tdo-time:hover { background: rgba(245,158,11,.2); }
.tdo-add-time { font-size: 11px; opacity: 0; cursor: pointer; transition: opacity .15s; }
.tdo:hover .tdo-add-time { opacity: 0.5; }
.tdo-add-time:hover { opacity: 1 !important; }
.tdo-del {
  font-size: 10px; color: var(--tx3); opacity: 0; cursor: pointer;
  transition: all .15s; padding: 2px 4px; border-radius: 4px; flex-shrink: 0;
}
.tdo:hover .tdo-del { opacity: 0.5; }
.tdo-del:hover { opacity: 1 !important; color: var(--red); background: var(--redd); }

.reminder-editor { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.reminder-editor-input {
  width: 80px; height: 24px; background: var(--s2); border: 1px solid var(--amber);
  border-radius: 5px; color: var(--tx); font-size: 11px; padding: 0 6px; outline: none;
}
.reminder-editor-input:focus { box-shadow: 0 0 0 2px rgba(245,158,11,.2); }
.reminder-editor-ok, .reminder-editor-cancel {
  width: 22px; height: 22px; border-radius: 5px;
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; cursor: pointer; border: none; transition: all .12s;
}
.reminder-editor-ok { background: rgba(38,160,123,.15); color: var(--teal); }
.reminder-editor-ok:hover { background: rgba(38,160,123,.3); }
.reminder-editor-cancel { background: rgba(255,100,100,.1); color: #f66; }
.reminder-editor-cancel:hover { background: rgba(255,100,100,.2); }

/* ── 空状态提示 ── */
.empty-hint {
  text-align: center; padding: 16px 0; font-size: 12px; color: var(--tx3);
}

/* ── 小红花 ── */
.flower {
  margin: 10px auto 0;
  background: linear-gradient(135deg, rgba(255,182,193,.15), rgba(255,105,180,.12));
  border: 1px solid rgba(255,182,193,.4); border-radius: 10px;
  padding: 8px 18px; font-size: 12px; color: #ff69b4;
  white-space: nowrap; display: flex; align-items: center; justify-content: center; gap: 6px;
  box-shadow: 0 2px 12px rgba(255,105,180,.15);
  width: fit-content;
}
.flower-icon { font-size: 16px; }
.flower-enter-active .flower-icon { animation: flowerSpin 1s ease-in-out; }
@keyframes flowerSpin { 0% { transform: scale(0) rotate(-180deg); } 60% { transform: scale(1.3) rotate(20deg); } 100% { transform: scale(1) rotate(0deg); } }
.flower-enter-active { animation: flowerIn .4s ease forwards; }
.flower-leave-active { animation: flowerOut .3s ease forwards; }
@keyframes flowerIn { from { opacity: 0; transform: translateY(6px) scale(0.92); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes flowerOut { from { opacity: 1; transform: translateY(0) scale(1); } to { opacity: 0; transform: translateY(-6px) scale(0.92); } }

.sp-todo-modal {
  position: absolute; bottom: 0; left: 0; right: 0;
  background: var(--s1); border: .5px solid var(--bd2);
  border-radius: 0 0 14px 14px; padding: 14px 16px;
  backdrop-filter: blur(12px); z-index: 20;
  display: block !important;
  box-shadow: 0 -4px 20px rgba(0,0,0,.15);
}
.sp-modal-enter-active { animation: spModalIn .2s ease; }
.sp-modal-leave-active { animation: spModalOut .15s ease; }
@keyframes spModalIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
@keyframes spModalOut { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(10px); } }

/* ── 最近文档 ── */
.drow { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: .5px solid var(--bd); cursor: pointer; transition: background .12s; }
.drow:first-child { border-top: none; }
.drow:hover { background: rgba(255,255,255,.02); }
.dr-t { flex: 1; font-size: 12px; color: var(--tx2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dr-m { font-size: 10px; color: var(--tx3); white-space: nowrap; }

/* ── 学习进度 ── */
.prw { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; cursor: pointer; border-radius: 6px; padding: 2px 0; transition: background .12s; }
.prw:hover { background: rgba(255,255,255,.02); }
.prl { font-size: 11px; color: var(--tx2); width: 80px; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prb { flex: 1; height: 5px; background: var(--s3); border-radius: 3px; overflow: hidden; }
.prf { height: 100%; border-radius: 3px; transition: width .4s ease; }
.prp { font-size: 10px; color: var(--tx3); width: 32px; text-align: right; flex-shrink: 0; }

/* ── Token 图表 ── */
.token-chart { display: flex; align-items: flex-end; gap: 4px; height: 80px; padding-bottom: 4px; }
.sp-bar-wrap { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; cursor: pointer; }
.sp-bar { width: 100%; border-radius: 4px 4px 2px 2px; transition: opacity .15s, height .2s; min-height: 4px; }
.sp-lbl {
  font-size: 12px; color: var(--tx3); text-align: center;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  transition: all .15s; min-height: 18px; line-height: 1.4;
}
.sp-lbl.active { color: var(--amber); font-size: 11px; line-height: 1.5; white-space: normal; text-overflow: unset; overflow: visible; }
.sp-lbl-day { display: block; color: var(--tx2); font-size: 11px; }
.sp-lbl-tok { display: block; color: var(--amber); font-weight: 600; font-size: 12px; }
.sp-lbl-cny { display: block; color: var(--green); font-size: 11px; }
.token-summary { display: flex; gap: 16px; margin-top: 10px; font-size: 12px; color: var(--tx3); flex-wrap: wrap; }
.token-summary strong { color: var(--tx2); font-weight: 600; }

/* ── 日历 ── */
.sc-hd { display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 8px; }
.sc-title { font-size: 11px; color: var(--tx2); font-weight: 500; }
.sc-nav { background: none; border: none; color: var(--tx3); cursor: pointer; font-size: 14px; padding: 0 4px; line-height: 1; }
.sc-nav:hover { color: var(--tx); }
.sc-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.sc-dow { font-size: 9px; color: var(--tx3); text-align: center; padding: 2px 0; font-weight: 500; }
.sc-day {
  font-size: 10px; text-align: center; padding: 2px 1px; border-radius: 5px;
  line-height: 1.3; color: var(--tx2); display: flex; flex-direction: column;
  align-items: center; justify-content: center; min-height: 22px;
}
.sc-day.today {
  background: var(--amber); color: #1a0e00; font-weight: 700;
  border-radius: 50%; width: 20px; height: 20px; margin: 0 auto;
}
.sc-day.other-month { color: var(--tx3); opacity: 0.35; }
.sc-day.holiday { color: var(--green); }
.sc-day.workday { color: var(--red, #f87171); }
.sc-badge { font-size: 7px; line-height: 1; margin-top: 1px; letter-spacing: -.3px; }
.sc-day.holiday .sc-badge { color: var(--green); }
.sc-day.workday .sc-badge { color: var(--red, #f87171); }

/* ── 自定义添加快捷入口面板 ── */
.add-panel-overlay {
  position: fixed; inset: 0; z-index: 9998;
  background: rgba(0,0,0,.5); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center;
}
.add-panel {
  width: 380px; max-height: 520px; overflow-y: auto;
  background: var(--s1); border: 1px solid var(--bd2);
  border-radius: 16px; padding: 0;
  box-shadow: 0 16px 48px rgba(0,0,0,.4);
}
.add-panel-hd {
  display: flex; align-items: center; padding: 16px 18px;
  border-bottom: .5px solid var(--bd);
}
.add-panel-back {
  font-size: 20px; cursor: pointer; color: var(--tx2);
  padding: 0 8px 0 0; transition: color .15s;
}
.add-panel-back:hover { color: var(--tx); }
.add-panel-title { flex: 1; font-size: 15px; font-weight: 600; color: var(--tx); }
.add-panel-done {
  padding: 6px 16px; border-radius: 8px; border: none;
  background: var(--amber); color: #1a0e00; font-weight: 600;
  font-size: 13px; cursor: pointer; transition: filter .15s;
}
.add-panel-done:hover { filter: brightness(1.1); }

.add-field { padding: 14px 18px; }
.add-input {
  width: 100%; padding: 10px 12px; border-radius: 10px;
  background: var(--s2); border: 1px solid var(--bd);
  color: var(--tx); font-size: 13px; outline: none;
  font-family: var(--fn); transition: border-color .15s;
}
.add-input:focus { border-color: var(--amber); }


.add-name-row { display: flex; align-items: center; gap: 10px; }
.add-name-icon { width: 28px; height: 28px; border-radius: 6px; object-fit: contain; flex-shrink: 0; }
.add-name-icon-placeholder {
  width: 28px; height: 28px; border-radius: 6px;
  background: var(--s2); display: flex; align-items: center; justify-content: center;
  font-size: 16px; flex-shrink: 0;
}
.add-name-input { flex: 1; }

.add-icon-tabs {
  display: flex; gap: 0; padding: 0 18px; margin-bottom: 12px;
}
.add-icon-tabs button {
  flex: 1; padding: 8px 0; border: none; background: var(--s2);
  color: var(--tx3); font-size: 12px; cursor: pointer;
  transition: all .15s;
}
.add-icon-tabs button:first-child { border-radius: 8px 0 0 8px; }
.add-icon-tabs button:last-child { border-radius: 0 8px 8px 0; }
.add-icon-tabs button.active { background: var(--amber); color: #1a0e00; font-weight: 600; }

.add-icon-grid {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px;
  padding: 0 18px 18px;
}
.add-icon-item {
  width: 60px; height: 60px; border-radius: 12px;
  background: var(--s2); display: flex; align-items: center; justify-content: center;
  cursor: pointer; border: 2px solid transparent; transition: all .15s;
  overflow: hidden; margin: 0 auto;
}
.add-icon-item.selected { border-color: var(--amber); }
.add-icon-item:hover { border-color: var(--bd2); }
.add-icon-item img { width: 36px; height: 36px; object-fit: contain; }
.add-icon-hint { grid-column: span 4; text-align: center; color: var(--tx3); font-size: 12px; padding: 16px 0; }

.add-color-grid {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px;
  padding: 0 18px 18px;
}
.add-color-item {
  width: 60px; height: 60px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; border: 2px solid transparent; transition: all .15s;
  font-size: 20px; font-weight: 700; color: #fff; margin: 0 auto;
}
.add-color-item.selected { border-color: #fff; box-shadow: 0 0 0 2px var(--amber); }
.add-color-item:hover { transform: scale(1.05); }

.add-panel-enter-active { animation: panelIn .25s ease; }
.add-panel-leave-active { animation: panelOut .2s ease; }
@keyframes panelIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
@keyframes panelOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(0.95); } }

/* ── 快捷入口右键菜单 ── */
.ql-ctx-menu {
  position: fixed; z-index: 10000;
  background: var(--s1); border: .5px solid var(--bd2);
  border-radius: 10px; padding: 4px; min-width: 130px;
  box-shadow: 0 8px 28px rgba(0,0,0,.35);
  backdrop-filter: blur(16px);
}
.ql-ctx-item {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 12px; border-radius: 7px;
  font-size: 12px; color: var(--tx2); cursor: pointer;
  transition: all .12s;
}
.ql-ctx-item:hover { background: var(--s2); color: var(--tx); }
.ql-ctx-danger:hover { background: var(--redd); color: var(--red); }
.ql-ctx-icon { font-size: 13px; flex-shrink: 0; }
.ql-ctx-divider { height: .5px; background: var(--bd); margin: 2px 8px; }
.ql-ctx-enter-active { animation: qlCtxIn .15s ease; }
.ql-ctx-leave-active { animation: qlCtxOut .1s ease; }
@keyframes qlCtxIn { from { opacity: 0; transform: scale(.95); } to { opacity: 1; transform: scale(1); } }
@keyframes qlCtxOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(.95); } }

/* ── 响应式 ── */
@media (max-width: 1200px) {
  .dw-3 { grid-column: span 6; }
  .dw-4 { grid-column: span 6; }
  .dw-5 { grid-column: span 6; }
  .dw-8 { grid-column: span 12; }
}
@media (max-width: 760px) {
  .dash-grid { grid-template-columns: 1fr 1fr; }
  .dw, .dw-3, .dw-4, .dw-5, .dw-6, .dw-8, .dw-12 { grid-column: span 2; }
  .ql-grid { grid-template-columns: repeat(4, 1fr); }
  .global-reminder { min-width: auto; left: 12px; right: 12px; bottom: 12px; }
  .add-panel { width: calc(100vw - 32px); }
}
</style>
