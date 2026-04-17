<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'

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

// ── Token 趋势数据 ──
const tokenData = ref([
  { day: '周一', val: 12400, model: 'DeepSeek-V3', cny: 0.025 },
  { day: '周二', val: 22100, model: 'GPT-4o', cny: 0.044 },
  { day: '周三', val: 9800, model: 'DeepSeek-V3', cny: 0.020 },
  { day: '周四', val: 25600, model: 'DeepSeek-V3', cny: 0.051 },
  { day: '周五', val: 18200, model: 'Qwen2.5', cny: 0.036 },
  { day: '周六', val: 34500, model: 'DeepSeek-V3', cny: 0.069 },
  { day: '今天', val: 24700, model: 'DeepSeek-V3', cny: 0.049 },
])
const maxToken = computed(() => Math.max(...tokenData.value.map(d => d.val)))
const hoveredBar = ref<number | null>(null)

// ── 待办清单 ──
type TodoItem = { id: number; text: string; done: boolean; time?: string; reminderSet?: boolean }
const todos = ref<TodoItem[]>([
  { id: 1, text: '阅读 GQA 原论文', done: true },
  { id: 2, text: '完成代码实现', done: true },
  { id: 3, text: '发布多模态综述', done: false, time: '14:00' },
  { id: 4, text: '更新 RAG 数据集 v2', done: false },
  { id: 5, text: '回复评论区问题', done: false },
])
const showTodoModal = ref(false)
const newTodoText = ref('')
const newTodoTime = ref('')
const allDone = computed(() => todos.value.length > 0 && todos.value.every(t => t.done))
const showFlower = ref(false)

// 监听 allDone 变化，触发小红花动画
watch(allDone, (val) => {
  if (val) {
    showFlower.value = true
    // 3秒后自动隐藏
    setTimeout(() => { showFlower.value = false }, 5000)
  } else {
    showFlower.value = false
  }
})

function toggleTodo(id: number) {
  const todo = todos.value.find(t => t.id === id)
  if (!todo) return
  todo.done = !todo.done
  if (todo.done) {
    ui.toast('✅ 已完成', 'success')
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
  // 如果设置了提醒时间，注册提醒
  if (newItem.time) {
    scheduleReminder(newItem)
  }
  newTodoText.value = ''
  newTodoTime.value = ''
  showTodoModal.value = false
  ui.toast('✅ 待办已添加', 'success')
}

// ── 定时提醒 ──
const reminderTimers = new Map<number, ReturnType<typeof setTimeout>>()

function scheduleReminder(todo: TodoItem) {
  if (!todo.time || todo.done) return
  // 清除旧的定时器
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
      triggerReminder(todo)
      reminderTimers.delete(todo.id)
    }, diff)
    reminderTimers.set(todo.id, timer)
    todo.reminderSet = true
  }
}

function triggerReminder(todo: TodoItem) {
  // 浏览器通知
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('⏰ 待办提醒', {
      body: todo.text,
      icon: '🐾'
    })
  }
  // 页面内 toast 提醒
  ui.toast(`⏰ 提醒：${todo.text}`, 'info')
  // 闪烁效果
  document.title = `⏰ ${todo.text} - kapibala`
  setTimeout(() => { document.title = 'kapibala 社区' }, 5000)
}

function setReminderTime(todo: TodoItem, event: Event) {
  event.stopPropagation()
  const newTime = prompt('设置提醒时间（格式 HH:MM）：', todo.time || '')
  if (!newTime || !/^\d{2}:\d{2}$/.test(newTime)) {
    if (newTime !== null) ui.toast('时间格式不正确，请使用 HH:MM', 'error')
    return
  }
  todo.time = newTime
  scheduleReminder(todo)
  ui.toast(`⏰ 已设置 ${newTime} 提醒`, 'success')
}

function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission()
  }
}

// ── 编辑布局模式 ──
const editMode = ref(false)
function toggleEditMode() {
  editMode.value = !editMode.value
  if (editMode.value) {
    ui.toast('进入编辑模式，可拖拽调整卡片位置', 'info')
  } else {
    ui.toast('✅ 布局已保存', 'success')
  }
}

// ── 快捷入口 ──
const quickLinks = [
  { icon: '🤖', label: 'ChatGPT', bg: 'rgba(16,163,127,.18)', action: () => ui.toast('打开 ChatGPT', 'info') },
  { icon: '✦', label: 'Claude', bg: 'rgba(204,120,92,.18)', action: () => ui.toast('打开 Claude', 'info') },
  { icon: '🔍', label: 'DeepSeek', bg: 'var(--bld)', action: () => ui.toast('打开 DeepSeek', 'info') },
  { icon: '💻', label: 'Cursor', bg: 'rgba(30,30,46,.9)', action: () => ui.toast('打开 Cursor', 'info') },
  { icon: '📝', label: '笔记', bg: 'var(--ad)', action: () => router.push('/notes') },
  { icon: '🔑', label: 'API管理', bg: 'var(--gd)', action: () => router.push('/settings?tab=api') },
  { icon: '💰', label: '钱包', bg: 'var(--pld)', action: () => router.push('/settings?tab=wallet') },
]

// ── 最近文档 ──
const recentDocs = [
  { icon: '📄', title: 'GQA 深度解析', time: '2分钟前' },
  { icon: '📄', title: 'RLHF 实践指南', time: '3小时前' },
  { icon: '📄', title: '多模态综述（草稿）', time: '昨天' },
  { icon: '📄', title: 'Flash Attention v3 笔记', time: '2天前' },
]

// ── 学习进度 ──
const learningProgress = [
  { label: 'LLM 系列', pct: 72, color: 'var(--amber)' },
  { label: 'RAG 实战', pct: 45, color: 'var(--teal)' },
  { label: '强化学习', pct: 20, color: 'var(--blue)' },
  { label: '多模态', pct: 55, color: 'var(--purple)' },
]

// ── 本周数据 ──
const weekStats = [
  { num: '2,341', label: '帖子总浏览', color: 'var(--al)' },
  { num: '128', label: '收到点赞', color: 'var(--green)' },
  { num: '21h', label: '学习时长', color: 'var(--blue)' },
  { num: '🔥7', label: '连续打卡', color: 'var(--teal)' },
]

// ── 日历 ──
const calYear = ref(new Date().getFullYear())
const calMonth = ref(new Date().getMonth())
const calTitle = computed(() => `${calYear.value}年${calMonth.value + 1}月`)

interface CalDay {
  day: number | null
  isToday: boolean
  isOtherMonth: boolean
}

const calDays = computed((): CalDay[] => {
  const today = new Date()
  const y = calYear.value, m = calMonth.value
  const firstDow = new Date(y, m, 1).getDay()
  // 周一为第一天
  const offset = firstDow === 0 ? 6 : firstDow - 1
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const daysInPrev = new Date(y, m, 0).getDate()
  const cells: CalDay[] = []
  for (let i = offset - 1; i >= 0; i--) {
    cells.push({ day: daysInPrev - i, isToday: false, isOtherMonth: true })
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const isToday = y === today.getFullYear() && m === today.getMonth() && d === today.getDate()
    cells.push({ day: d, isToday, isOtherMonth: false })
  }
  const remaining = 35 - cells.length
  for (let d = 1; d <= Math.max(0, remaining); d++) {
    cells.push({ day: d, isToday: false, isOtherMonth: true })
  }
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

onMounted(() => {
  updateClock()
  clockTimer = setInterval(updateClock, 1000)
  requestNotificationPermission()
  // 初始化所有待办的定时提醒
  todos.value.forEach(t => {
    if (t.time && !t.done) scheduleReminder(t)
  })
})

onUnmounted(() => {
  clearInterval(clockTimer)
  // 清除所有提醒定时器
  reminderTimers.forEach(timer => clearTimeout(timer))
  reminderTimers.clear()
})
</script>

<template>
  <div id="page-space" class="page on" style="flex-direction:column; overflow:hidden">
    <div class="space-scr" :class="{ 'edit-mode': editMode }">
      <div class="dash-wrap">
        <!-- 欢迎栏 -->
        <div class="dash-hd">
          <div class="dash-avatar">🐾</div>
          <div>
            <div class="dash-greeting">欢迎回来，{{ auth.user?.nickname || 'Kapy 同学' }} 👋</div>
            <div class="dash-sub">愿你以渺小启程，以伟大结尾</div>
          </div>
          <button class="dash-edit-btn" :class="{ active: editMode }" @click="toggleEditMode">
            {{ editMode ? '✅ 完成编辑' : '✏️ 编辑布局' }}
          </button>
        </div>

        <!-- 12列仪表盘网格 -->
        <div class="dash-grid" id="dashGrid">
          <!-- 卡片0：时钟 -->
          <div class="dw dw-3" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh"><span class="wi">🕐</span><span class="wt">当前时间</span></div>
            <div class="clk">{{ clockTime }}</div>
            <div class="clk-d">{{ clockDate }}</div>
            <!-- 内嵌日历 -->
            <div class="space-cal">
              <div class="sc-hd">
                <button class="sc-nav" @click="calNav(-1)">‹</button>
                <span class="sc-title">{{ calTitle }}</span>
                <button class="sc-nav" @click="calNav(1)">›</button>
              </div>
              <div class="sc-grid">
                <div v-for="dow in ['一','二','三','四','五','六','日']" :key="dow" class="sc-dow">{{ dow }}</div>
                <div
                  v-for="(cell, i) in calDays"
                  :key="i"
                  class="sc-day"
                  :class="{
                    today: cell.isToday,
                    'other-month': cell.isOtherMonth
                  }"
                >{{ cell.day }}</div>
              </div>
            </div>
          </div>

          <!-- 卡片1：快捷入口 -->
          <div class="dw dw-4" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh"><span class="wi">⚡</span><span class="wt">快捷入口</span></div>
            <div class="ql-grid">
              <div v-for="ql in quickLinks" :key="ql.label"
                   class="ql" @click="ql.action()">
                <div class="ql-ico" :style="{ background: ql.bg }">{{ ql.icon }}</div>
                {{ ql.label }}
              </div>
              <div class="ql ql-add" @click="ui.toast('添加快捷入口', 'info')">＋ 添加</div>
            </div>
          </div>

          <!-- 卡片2：本周数据 -->
          <div class="dw dw-5" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh"><span class="wi">📊</span><span class="wt">本周数据</span></div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px">
              <div v-for="s in weekStats" :key="s.label" class="ms-card">
                <div class="ms-num" :style="{ color: s.color }">{{ s.num }}</div>
                <div class="ms-lbl">{{ s.label }}</div>
              </div>
            </div>
          </div>

          <!-- 卡片3：待办清单 -->
          <div class="dw dw-4" :draggable="editMode" style="position:relative">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh">
              <span class="wi">✅</span><span class="wt">待办清单</span>
              <button class="btn btn-g btn-xs" style="margin-left:auto" @click="showTodoModal = true">＋ 新建</button>
            </div>
            <div id="goalList">
              <div v-for="todo in todos" :key="todo.id" class="tdo">
                <div class="tdc" :class="{ ck: todo.done }" @click="toggleTodo(todo.id)">{{ todo.done ? '✓' : '' }}</div>
                <span class="tdt" :class="{ ck: todo.done }">{{ todo.text }}</span>
                <span v-if="todo.time && !todo.done" class="tdo-time" @click="setReminderTime(todo, $event)">⏰ {{ todo.time }}</span>
                <span v-if="!todo.time && !todo.done" class="tdo-add-time" @click="setReminderTime(todo, $event)" title="添加提醒">🔔</span>
              </div>
            </div>
            <!-- 全部完成小红花 -->
            <Transition name="flower">
              <div v-if="allDone" class="flower show">
                <span class="flower-icon">🌸</span>
                <span>今日目标全部完成！</span>
              </div>
            </Transition>
            <!-- 新建待办弹窗 -->
            <Transition name="modal">
              <div v-if="showTodoModal" class="todo-modal">
                <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:10px">新建日程</div>
                <input class="fi" v-model="newTodoText" placeholder="待办事项..." style="margin-bottom:8px" @keydown.enter="addTodo()" />
                <label class="fl" style="margin-top:0; font-size:11px; color:var(--tx3)">提醒时间（可选，留空则无闹钟）</label>
                <input class="fi" type="time" v-model="newTodoTime" style="margin-bottom:10px" />
                <div style="display:flex; gap:6px; justify-content:flex-end">
                  <button class="btn btn-g btn-xs" @click="showTodoModal = false">取消</button>
                  <button class="btn btn-p btn-xs" @click="addTodo()">添加</button>
                </div>
              </div>
            </Transition>
          </div>

          <!-- 卡片4：最近文档 -->
          <div class="dw dw-8" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh"><span class="wi">📄</span><span class="wt">最近文档</span></div>
            <div>
              <div v-for="doc in recentDocs" :key="doc.title"
                   class="drow" @click="router.push('/notes')">
                <span>{{ doc.icon }}</span>
                <span class="dr-t">{{ doc.title }}</span>
                <span class="dr-m">{{ doc.time }}</span>
              </div>
            </div>
          </div>

          <!-- 卡片5：学习进度 -->
          <div class="dw dw-6" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh"><span class="wi">📈</span><span class="wt">学习进度</span></div>
            <div>
              <div v-for="p in learningProgress" :key="p.label" class="prw">
                <span class="prl">{{ p.label }}</span>
                <div class="prb">
                  <div class="prf" :style="{ width: p.pct + '%', background: p.color }"></div>
                </div>
                <span class="prp">{{ p.pct }}%</span>
              </div>
            </div>
            <button class="btn btn-g btn-xs" style="margin-top:9px" @click="router.push('/learn')">查看完整路径 →</button>
          </div>

          <!-- 卡片6：Token 消耗趋势 -->
          <div class="dw dw-12" :draggable="editMode">
            <span v-if="editMode" class="dw-drag-handle">⠿⠿</span>
            <div class="wh">
              <span class="wi">⚡</span>
              <span class="wt">Token 消耗趋势（近7天）</span>
              <button class="btn btn-g btn-xs" style="margin-left:auto" @click="router.push('/settings?tab=api')">查看详情</button>
            </div>
            <!-- 柱状图 -->
            <div class="token-chart">
              <div v-for="(d, i) in tokenData" :key="d.day"
                   class="sp-bar-wrap"
                   @mouseenter="hoveredBar = i"
                   @mouseleave="hoveredBar = null">
                <div class="sp-bar"
                     :style="{
                       height: Math.max(6, Math.round((d.val / maxToken) * 56)) + 'px',
                       background: i === tokenData.length - 1 ? 'var(--amber)' : 'var(--ad)',
                       opacity: hoveredBar === i ? '0.75' : '1'
                     }"></div>
                <div class="sp-lbl" :class="{ active: hoveredBar === i }">
                  <template v-if="hoveredBar === i">
                    <span class="sp-lbl-day">{{ d.day }}</span>
                    <span class="sp-lbl-tok">{{ (d.val / 1000).toFixed(1) }}K</span>
                    <span class="sp-lbl-cny">¥{{ d.cny.toFixed(2) }}</span>
                  </template>
                  <template v-else>{{ d.day }}</template>
                </div>
              </div>
            </div>
            <!-- Token 汇总 -->
            <div class="token-summary">
              <span>总计：<strong>{{ tokenData.reduce((s,d) => s+d.val, 0).toLocaleString() }}</strong> tokens</span>
              <span>日均：<strong>{{ Math.round(tokenData.reduce((s,d) => s+d.val, 0) / tokenData.length).toLocaleString() }}</strong> tokens</span>
              <span style="margin-left:auto; color:var(--amber)">⚡ DeepSeek-V3 主力</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.space-scr { flex: 1; overflow-y: auto; }
.dash-wrap { padding: 20px 22px 32px; }
.dash-hd { display: flex; align-items: center; gap: 14px; margin-bottom: 20px; }
.dash-avatar {
  width: 38px; height: 38px; border-radius: 9px;
  background: linear-gradient(135deg, var(--amber), #c46a2a);
  display: flex; align-items: center; justify-content: center;
  font-size: 20px; flex-shrink: 0;
}
.dash-greeting { font-size: 17px; font-weight: 500; color: var(--tx); margin-bottom: 1px; }
.dash-sub { font-size: 12px; color: var(--tx3); }

/* ── 编辑布局按钮 ── */
.dash-edit-btn {
  margin-left: auto;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid var(--bd2);
  background: var(--s1);
  color: var(--tx2);
  font-size: 12px;
  cursor: pointer;
  transition: all .2s;
  white-space: nowrap;
}
.dash-edit-btn:hover { border-color: var(--amber); color: var(--amber); }
.dash-edit-btn.active {
  background: var(--amber);
  color: #1a0e00;
  border-color: var(--amber);
  font-weight: 600;
}

/* ── 编辑模式 ── */
.edit-mode .dw {
  border: 1.5px dashed var(--amber) !important;
  cursor: grab;
}
.edit-mode .dw:active { cursor: grabbing; }
.dw-drag-handle {
  position: absolute;
  top: 6px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 10px;
  color: var(--amber);
  opacity: 0.6;
  cursor: grab;
  user-select: none;
  letter-spacing: 1px;
}

/* ── 12列网格 ── */
.dash-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: 12px; }
.dw {
  background: var(--s1); border: .5px solid var(--bd); border-radius: 14px;
  padding: 14px 16px; position: relative; transition: border-color .15s;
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

/* ── 时钟 ── */
.clk { font-size: 28px; font-weight: 700; color: var(--tx); font-variant-numeric: tabular-nums; letter-spacing: .02em; }
.clk-d { font-size: 11px; color: var(--tx3); margin-top: 4px; }

/* ── 快捷入口 ── */
.ql-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.ql {
  display: flex; flex-direction: column; align-items: center; gap: 5px;
  padding: 8px 4px; border-radius: 8px; cursor: pointer; font-size: 10px;
  color: var(--tx2); transition: background .12s;
}
.ql:hover { background: var(--s2); color: var(--tx); }
.ql-ico { width: 28px; height: 28px; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-size: 14px; }
.ql-add { color: var(--tx3); font-size: 11px; }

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
.tdo-add-time {
  font-size: 11px; opacity: 0; cursor: pointer;
  transition: opacity .15s;
}
.tdo:hover .tdo-add-time { opacity: 0.5; }
.tdo-add-time:hover { opacity: 1 !important; }

/* ── 小红花 ── */
.flower {
  position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
  background: linear-gradient(135deg, rgba(255,182,193,.15), rgba(255,105,180,.12));
  border: 1px solid rgba(255,182,193,.4);
  border-radius: 10px; padding: 8px 18px; font-size: 12px; color: #ff69b4;
  white-space: nowrap; display: flex; align-items: center; gap: 6px;
  box-shadow: 0 2px 12px rgba(255,105,180,.15);
}
.flower-icon { font-size: 16px; animation: flowerSpin 1s ease-in-out; }
@keyframes flowerSpin {
  0% { transform: scale(0) rotate(-180deg); }
  60% { transform: scale(1.3) rotate(20deg); }
  100% { transform: scale(1) rotate(0deg); }
}
.flower-enter-active { animation: flowerIn .4s ease; }
.flower-leave-active { animation: flowerOut .3s ease; }
@keyframes flowerIn {
  from { opacity: 0; transform: translateX(-50%) translateY(8px) scale(0.9); }
  to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
}
@keyframes flowerOut {
  from { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
  to { opacity: 0; transform: translateX(-50%) translateY(-8px) scale(0.9); }
}

/* ── 新建待办弹窗 ── */
.todo-modal {
  position: absolute; bottom: 0; left: 0; right: 0;
  background: rgba(18,16,14,.98); border: .5px solid var(--bd2);
  border-radius: 0 0 14px 14px; padding: 14px 16px;
  backdrop-filter: blur(12px); z-index: 10;
}
.modal-enter-active { animation: modalIn .2s ease; }
.modal-leave-active { animation: modalOut .15s ease; }
@keyframes modalIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
@keyframes modalOut { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(10px); } }

/* ── 最近文档 ── */
.drow { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: .5px solid var(--bd); cursor: pointer; transition: background .12s; }
.drow:first-child { border-top: none; }
.drow:hover { background: rgba(255,255,255,.02); }
.dr-t { flex: 1; font-size: 12px; color: var(--tx2); }
.dr-m { font-size: 10px; color: var(--tx3); white-space: nowrap; }

/* ── 学习进度 ── */
.prw { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.prl { font-size: 11px; color: var(--tx2); width: 60px; flex-shrink: 0; }
.prb { flex: 1; height: 5px; background: var(--s3); border-radius: 3px; overflow: hidden; }
.prf { height: 100%; border-radius: 3px; transition: width .4s ease; }
.prp { font-size: 10px; color: var(--tx3); width: 32px; text-align: right; flex-shrink: 0; }

/* ── Token 图表 ── 放大字体，对齐原型 */
.token-chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 80px;
  padding-bottom: 4px;
}
.sp-bar-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.sp-bar {
  width: 100%;
  border-radius: 4px 4px 2px 2px;
  transition: opacity .15s, height .2s;
  min-height: 4px;
}
.sp-lbl {
  font-size: 12px;
  color: var(--tx3);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all .15s;
  min-height: 18px;
  line-height: 1.4;
}
.sp-lbl.active {
  color: var(--amber);
  font-size: 11px;
  line-height: 1.5;
  white-space: normal;
  text-overflow: unset;
  overflow: visible;
}
.sp-lbl-day { display: block; color: var(--tx2); font-size: 11px; }
.sp-lbl-tok { display: block; color: var(--amber); font-weight: 600; font-size: 12px; }
.sp-lbl-cny { display: block; color: var(--green); font-size: 11px; }

/* ── Token 汇总 ── */
.token-summary {
  display: flex;
  gap: 16px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--tx3);
}
.token-summary strong {
  color: var(--tx2);
  font-weight: 600;
}

/* ── 响应式 ── */
@media (max-width: 1200px) {
  .dw-3 { grid-column: span 6; }
  .dw-4 { grid-column: span 6; }
  .dw-5 { grid-column: span 6; }
  .dw-8 { grid-column: span 12; }
}

/* ── 内嵌日历 ── */
.space-cal { margin-top: 10px; }
.sc-hd { display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 8px; }
.sc-title { font-size: 11px; color: var(--tx2); font-weight: 500; }
.sc-nav { background: none; border: none; color: var(--tx3); cursor: pointer; font-size: 14px; padding: 0 4px; line-height: 1; font-family: var(--fn); }
.sc-nav:hover { color: var(--tx); }
.sc-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.sc-dow { font-size: 9px; color: var(--tx3); text-align: center; padding: 2px 0; font-weight: 500; }
.sc-day { font-size: 10px; text-align: center; padding: 3px 1px; border-radius: 5px; line-height: 1.4; color: var(--tx2); }
.sc-day.today {
  background: var(--amber); color: #1a0e00; font-weight: 700;
  border-radius: 50%; width: 20px; height: 20px;
  display: flex; align-items: center; justify-content: center; margin: 0 auto;
}
.sc-day.other-month { color: var(--tx3); opacity: 0.35; }

@media (max-width: 760px) {
  .dash-grid { grid-template-columns: 1fr 1fr; }
  .dw, .dw-3, .dw-4, .dw-5, .dw-6, .dw-8, .dw-12 { grid-column: span 2; }
  .ql-grid { grid-template-columns: repeat(4, 1fr); }
}
</style>
