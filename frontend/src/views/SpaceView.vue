<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { NoteApi } from '@/api/endpoints'
import type { Note } from '@/types'

const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const editMode = ref(false)
const now = ref(new Date())
const todos = ref<Array<{ id: string; content: string; done: boolean; time?: string }>>([
  { id: 't1', content: '完成 AI 编辑器 ghost text 预测', done: false, time: '18:00' },
  { id: 't2', content: '阅读 DeepSeek-V3 技术报告', done: true },
  { id: 't3', content: '整理本周学习笔记', done: false }
])
const newTodo = ref('')
const showAddTodo = ref(false)
const notes = ref<Note[]>([])

let clockTimer: ReturnType<typeof setInterval> | null = null

onMounted(async () => {
  clockTimer = setInterval(() => { now.value = new Date() }, 1000)
  try { notes.value = (await NoteApi.list()).slice(0, 6) } catch { notes.value = [] }
})
onBeforeUnmount(() => { if (clockTimer) clearInterval(clockTimer) })

const timeStr = computed(() => now.value.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }))
const dateStr = computed(() => now.value.toLocaleDateString('zh-CN', { weekday: 'long', month: 'long', day: 'numeric' }))

function addTodo() {
  if (!newTodo.value.trim()) return
  todos.value.push({ id: 't' + Date.now(), content: newTodo.value, done: false })
  newTodo.value = ''
  showAddTodo.value = false
}
function toggleTodo(id: string) {
  const t = todos.value.find((x) => x.id === id)
  if (t) t.done = !t.done
}
const doneCount = computed(() => todos.value.filter((t) => t.done).length)
const totalTodos = computed(() => todos.value.length)
const allDone = computed(() => totalTodos.value > 0 && doneCount.value === totalTodos.value)

const progress = ref([
  { label: 'LLM 课程', value: 0.65, color: '#d4844a' },
  { label: '论文阅读', value: 0.4, color: '#3db89a' },
  { label: '项目开发', value: 0.78, color: '#5a9fd4' }
])

const apiBars = computed(() =>
  Array.from({ length: 7 }).map((_, i) => ({
    day: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'][i],
    height: 18 + Math.round(Math.random() * 60)
  }))
)
</script>

<template>
  <div id="page-space" class="page on" style="flex-direction:column">
    <div class="space-scr" :class="{ 'edit-mode': editMode }">
      <div class="dash-wrap">
        <!-- 顶部欢迎栏 -->
        <header class="dash-hd">
          <div class="ava a44" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ auth.user?.nickname?.[0] || 'U' }}</div>
          <div>
            <div style="font-family:var(--fs); font-size:18px; font-weight:600">{{ now.getHours() < 12 ? '早上好' : now.getHours() < 18 ? '下午好' : '晚上好' }}，{{ auth.user?.nickname || '旅人' }}</div>
            <div style="font-size:11.5px; color:var(--tx3); margin-top:2px">{{ dateStr }} · 今天又是元气满满的一天</div>
          </div>
          <button class="dash-edit-btn" :class="{ active: editMode }" @click="editMode = !editMode">
            {{ editMode ? '✓ 完成编辑' : '⚙ 布局编辑' }}
          </button>
        </header>

        <div class="dash-grid">
          <!-- 时钟 -->
          <div class="dw dw-3">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh"><span class="wi">🕐</span><span class="wt">时钟 / 日历</span></div>
            <div class="clk">{{ timeStr }}</div>
            <div class="clk-d">{{ dateStr }}</div>
          </div>

          <!-- 快捷入口 -->
          <div class="dw dw-3">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh"><span class="wi">⚡</span><span class="wt">快捷入口</span></div>
            <div class="ql-grid">
              <div class="ql" @click="router.push({ name: 'notes' })"><div class="ql-ico" style="background:rgba(212,132,74,.18); color:var(--amber)">📝</div>笔记</div>
              <div class="ql" @click="router.push({ name: 'plaza' })"><div class="ql-ico" style="background:rgba(61,184,154,.18); color:var(--teal)">🌐</div>广场</div>
              <div class="ql" @click="router.push({ name: 'learn' })"><div class="ql-ico" style="background:rgba(90,159,212,.18); color:var(--blue)">📚</div>学习</div>
              <div class="ql" @click="router.push({ name: 'tools' })"><div class="ql-ico" style="background:rgba(155,92,218,.18); color:var(--purple)">🛠</div>工具</div>
              <div class="ql" @click="ui.openPublish('article')"><div class="ql-ico" style="background:rgba(212,132,74,.18); color:var(--amber)">✏️</div>写作</div>
              <div class="ql" @click="router.push({ name: 'profile' })"><div class="ql-ico" style="background:rgba(91,171,110,.18); color:var(--green)">💼</div>钱包</div>
              <div class="ql ql-add">+</div>
            </div>
          </div>

          <!-- 统计指标 -->
          <div class="dw dw-6">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh"><span class="wi">📊</span><span class="wt">本周指标</span></div>
            <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:8px">
              <div class="ms-card"><div class="ms-num">{{ auth.user?.points || 0 }}</div><div class="ms-lbl">积分</div></div>
              <div class="ms-card"><div class="ms-num">{{ notes.length }}</div><div class="ms-lbl">笔记</div></div>
              <div class="ms-card"><div class="ms-num">{{ doneCount }}/{{ totalTodos }}</div><div class="ms-lbl">任务</div></div>
              <div class="ms-card"><div class="ms-num">{{ auth.user?.followers || 0 }}</div><div class="ms-lbl">粉丝</div></div>
            </div>
            <div class="sep"></div>
            <div class="sec-lbl">学习进度</div>
            <div v-for="p in progress" :key="p.label" class="prw">
              <div class="prl">{{ p.label }}</div>
              <div class="prb"><div class="prf" :style="{ width: (p.value * 100) + '%', background: p.color }"></div></div>
              <div class="prp">{{ Math.round(p.value * 100) }}%</div>
            </div>
          </div>

          <!-- 待办 -->
          <div class="dw dw-4">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh">
              <span class="wi">✅</span><span class="wt">今日待办</span>
              <button class="btn btn-g btn-xs" style="margin-left:auto" @click="showAddTodo = !showAddTodo">+ 添加</button>
            </div>
            <div v-if="showAddTodo" class="todo-modal open">
              <div class="sec-lbl">新增待办</div>
              <input class="fi" v-model="newTodo" placeholder="写下要做的事" @keydown.enter="addTodo" />
              <div style="display:flex; gap:8px; margin-top:10px; justify-content:flex-end">
                <button class="btn btn-g btn-sm" @click="showAddTodo = false">取消</button>
                <button class="btn btn-p btn-sm" @click="addTodo">确定</button>
              </div>
            </div>
            <div v-for="t in todos" :key="t.id" class="tdo">
              <div class="tdc" :class="{ ck: t.done }" @click="toggleTodo(t.id)">{{ t.done ? '✓' : '' }}</div>
              <div class="tdt" :class="{ ck: t.done }">{{ t.content }}</div>
              <span v-if="t.time && !t.done" class="tdo-time">⏰ {{ t.time }}</span>
            </div>
            <div v-if="allDone" class="flower show">🌼 今日清零，真棒！</div>
          </div>

          <!-- 最近笔记 -->
          <div class="dw dw-4">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh"><span class="wi">📓</span><span class="wt">最近笔记</span>
              <button class="btn btn-g btn-xs" style="margin-left:auto" @click="router.push({ name: 'notes' })">打开 →</button>
            </div>
            <div v-for="n in notes" :key="n.id" class="drow" @click="router.push({ name: 'notes', params: { id: n.id } })">
              <span>📝</span>
              <div class="dr-t">{{ n.title || '（无标题）' }}</div>
              <div class="dr-m">{{ new Date(n.updatedAt).toLocaleDateString() }}</div>
            </div>
            <div v-if="!notes.length" style="color:var(--tx3); font-size:11.5px; padding:18px 0; text-align:center">
              还没有笔记，<a style="color:var(--al); cursor:pointer" @click="router.push({ name: 'notes' })">马上写一篇 →</a>
            </div>
          </div>

          <!-- API 使用柱状图 -->
          <div class="dw dw-4">
            <div class="dw-drag-handle">⋮⋮</div>
            <div class="wh"><span class="wi">📈</span><span class="wt">本周 Token 使用</span></div>
            <div style="display:flex; align-items:flex-end; gap:6px; height:110px">
              <div v-for="b in apiBars" :key="b.day" class="sp-bar-wrap">
                <div class="sp-bar" :style="{ height: b.height + 'px', background: 'linear-gradient(180deg,var(--amber),rgba(212,132,74,.25))' }"></div>
                <div class="sp-lbl">{{ b.day }}</div>
              </div>
            </div>
            <div class="pstats" style="margin-top:6px"><span>累计 128,450 tokens</span><span>预算 80%</span></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
