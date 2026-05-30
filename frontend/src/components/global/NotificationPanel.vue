<!-- 中文：通知下拉面板。展示最新若干条通知摘要。 -->
<script setup lang="ts">
import { ref, computed } from 'vue'
import { useUiStore } from '@/stores/ui'
import { useRouter } from 'vue-router'

const ui = useUiStore()
const router = useRouter()

const activeTab = ref<'system' | 'official' | 'interaction'>('system')

const notifications = ref([
  { id: 1, type: 'system', icon: '🔔', title: '系统更新', text: 'kapibala v2.1 已上线，新增 WebGPU AI 笔记功能', time: '1小时前', read: false, link: '' },
  { id: 2, type: 'interaction', icon: '👍', title: 'wangwu_ai 点赞了你的文章', text: '从零实现LLaMA3：GQA深度解析', time: '2小时前', read: false, link: '/post/1' },
  { id: 3, type: 'interaction', icon: '💬', title: 'rl_researcher 评论了你的文章', text: '非常清晰！请问 repeat_kv 会有额外显存开销吗？', time: '3小时前', read: false, link: '/post/1' },
  { id: 4, type: 'interaction', icon: '👥', title: 'ml_student 关注了你', text: '', time: '5小时前', read: true, link: '/author/ml_student' },
  { id: 5, type: 'official', icon: '📢', title: '官方公告', text: '平台新增 MCP 协议支持，欢迎开发者接入', time: '1天前', read: true, link: '' },
  { id: 6, type: 'official', icon: '🎁', title: '活动通知', text: '参与「AI 创作大赛」，最高奖励 ¥10,000', time: '2天前', read: true, link: '' },
  { id: 7, type: 'system', icon: '✅', title: '内容审核通过', text: '你发布的文章「Flash Attention v3 全面解析」已通过审核', time: '3天前', read: true, link: '/post/3' },
])

const filtered = computed(() => notifications.value.filter(n => n.type === activeTab.value))
const unreadCount = computed(() => notifications.value.filter(n => !n.read).length)

function markAllRead() {
  notifications.value.forEach(n => n.read = true)
  ui.toast('✅ 全部已读', 'success')
}

function handleClick(n: typeof notifications.value[0]) {
  n.read = true
  if (n.link) {
    router.push(n.link)
    ui.notificationOpen = false
  }
}
</script>

<template>
  <div v-if="ui.notificationOpen" class="notif-overlay" @click.self="ui.notificationOpen = false">
    <div class="notif-panel" :class="{ open: ui.notificationOpen }">
      <div class="notif-hd">
        <span style="font-size:14px; font-weight:600; color:var(--tx)">
          通知
          <span v-if="unreadCount > 0" class="notif-badge">{{ unreadCount }}</span>
        </span>
        <div style="display:flex; gap:8px; align-items:center">
          <button class="btn btn-g btn-xs" @click="markAllRead()">全部已读</button>
          <button style="background:none; border:none; color:var(--tx3); cursor:pointer; font-size:16px" @click="ui.notificationOpen = false">✕</button>
        </div>
      </div>
      <div class="notif-tabs">
        <div v-for="t in [{id:'system',label:'系统'},{id:'official',label:'官方'},{id:'interaction',label:'互动'}]" :key="t.id"
             class="notif-tab" :class="{ on: activeTab === t.id }" @click="activeTab = t.id as any">
          {{ t.label }}
          <span v-if="notifications.filter(n => n.type === t.id && !n.read).length > 0" class="notif-dot"></span>
        </div>
      </div>
      <div class="notif-list">
        <div v-for="n in filtered" :key="n.id" class="notif-item" :class="{ unread: !n.read }" @click="handleClick(n)">
          <div class="notif-icon">{{ n.icon }}</div>
          <div style="flex:1; min-width:0">
            <div style="font-size:12.5px; font-weight:500; color:var(--tx); margin-bottom:3px">{{ n.title }}</div>
            <div v-if="n.text" style="font-size:11px; color:var(--tx2); line-height:1.5; margin-bottom:3px">{{ n.text }}</div>
            <div style="font-size:10px; color:var(--tx3)">{{ n.time }}</div>
          </div>
          <div v-if="!n.read" class="notif-unread-dot"></div>
        </div>
        <div v-if="!filtered.length" style="text-align:center; padding:40px; color:var(--tx3); font-size:13px">暂无通知</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.notif-overlay { position: fixed; inset: 0; z-index: 7000; background: rgba(0,0,0,.3); }
.notif-panel { position: fixed; top: 0; right: 0; bottom: 0; width: 360px; max-width: 95vw; background: var(--s1); border-left: .5px solid var(--bd); display: flex; flex-direction: column; transform: translateX(0); }
.notif-hd { display: flex; align-items: center; justify-content: space-between; padding: 16px 18px; border-bottom: .5px solid var(--bd); flex-shrink: 0; }
.notif-badge { display: inline-flex; align-items: center; justify-content: center; background: var(--red); color: #fff; border-radius: 999px; font-size: 9px; padding: 1px 5px; min-width: 16px; margin-left: 6px; }
.notif-tabs { display: flex; padding: 0 18px; border-bottom: .5px solid var(--bd); flex-shrink: 0; }
.notif-tab { padding: 10px 14px; font-size: 12px; color: var(--tx2); cursor: pointer; border-bottom: 2px solid transparent; transition: all .15s; position: relative; }
.notif-tab.on { color: var(--al); border-bottom-color: var(--amber); }
.notif-tab:hover { color: var(--tx); }
.notif-dot { position: absolute; top: 8px; right: 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--red); }
.notif-list { flex: 1; overflow-y: auto; padding: 8px 0; }
.notif-item { display: flex; align-items: flex-start; gap: 12px; padding: 12px 18px; cursor: pointer; transition: background .12s; }
.notif-item:hover { background: rgba(255,255,255,.03); }
.notif-item.unread { background: rgba(212,132,74,.04); }
.notif-icon { width: 32px; height: 32px; border-radius: 8px; background: var(--s2); display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0; }
.notif-unread-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--amber); flex-shrink: 0; margin-top: 4px; }
</style>
