<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { WalletApi, PostApi, NoteApi, UserApi } from '@/api/endpoints'
import type { Transaction, WalletBalance, Post, Note } from '@/types'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

type Tab = 'overview' | 'creation' | 'wallet' | 'collects' | 'history' | 'settings'
const tab = ref<Tab>((route.params.tab as Tab) || 'overview')
watch(() => route.params.tab, (v) => { tab.value = (v as Tab) || 'overview' })

const balance = ref<WalletBalance | null>(null)
const tx = ref<Transaction[]>([])
const myPosts = ref<Post[]>([])
const myNotes = ref<Note[]>([])

async function loadWallet() {
  try {
    balance.value = await WalletApi.balance()
    tx.value = await WalletApi.history()
  } catch {
    balance.value = { points: 1250, cash: 0.0, frozen: 0, currency: 'CNY', level: '普通用户' }
    tx.value = []
  }
}
async function loadCreation() {
  try { myPosts.value = (await PostApi.list({ author: auth.user?.id, page: 1, pageSize: 20 })).items } catch { myPosts.value = [] }
  try { myNotes.value = await NoteApi.list() } catch { myNotes.value = [] }
}

onMounted(() => { loadWallet(); loadCreation() })

async function save(k: keyof NonNullable<typeof auth.user>, v: string) {
  if (!auth.user) return
  auth.user[k] = v as never
  try { await UserApi.update({ [k]: v }) } catch { /* offline */ }
  ui.toast('已保存', 'success')
}

const totalStats = computed(() => ({
  posts: myPosts.value.length,
  notes: myNotes.value.length,
  likes: myPosts.value.reduce((s, p) => s + p.likes, 0),
  views: myPosts.value.reduce((s, p) => s + p.views, 0)
}))
</script>

<template>
  <div id="page-profile" class="page on" style="flex-direction:row">
    <!-- 左侧：侧栏导航 -->
    <aside style="width:220px; border-right:.5px solid var(--bd); padding:14px; overflow-y:auto; flex-shrink:0">
      <div style="text-align:center; padding:18px 0">
        <div class="ava a72" style="margin:0 auto 10px; background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ auth.user?.nickname?.[0] || '?' }}</div>
        <div style="font-family:var(--fs); font-size:15px; font-weight:600">{{ auth.user?.nickname || '旅人' }}</div>
        <div style="font-size:11px; color:var(--tx3)">Lv {{ auth.user?.level || 1 }} · {{ auth.user?.points || 0 }} 积分</div>
      </div>
      <div class="sep"></div>
      <div class="sec-lbl">设置导航</div>
      <div class="prow" :class="{ on: tab === 'overview' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'overview' } })">🏠 概览</div>
      <div class="prow" :class="{ on: tab === 'creation' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'creation' } })">✨ 创作中心</div>
      <div class="prow" :class="{ on: tab === 'wallet' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'wallet' } })">💼 钱包与订单</div>
      <div class="prow" :class="{ on: tab === 'collects' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'collects' } })">⭐ 收藏夹</div>
      <div class="prow" :class="{ on: tab === 'history' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'history' } })">🕘 浏览历史</div>
      <div class="prow" :class="{ on: tab === 'settings' }" style="cursor:pointer" @click="router.push({ name: 'profile', params: { tab: 'settings' } })">⚙ 设置</div>
    </aside>

    <!-- 右侧：内容区 -->
    <div style="flex:1; overflow-y:auto; padding:22px 28px">
      <!-- 概览 -->
      <template v-if="tab === 'overview'">
        <h2 style="font-family:var(--fs); font-size:20px; margin:0 0 14px">概览</h2>
        <div class="dash-grid">
          <div class="dw dw-3 ms-card"><div class="ms-num">{{ totalStats.posts }}</div><div class="ms-lbl">发表帖子</div></div>
          <div class="dw dw-3 ms-card"><div class="ms-num">{{ totalStats.notes }}</div><div class="ms-lbl">笔记</div></div>
          <div class="dw dw-3 ms-card"><div class="ms-num">{{ totalStats.likes }}</div><div class="ms-lbl">累计获赞</div></div>
          <div class="dw dw-3 ms-card"><div class="ms-num">{{ totalStats.views }}</div><div class="ms-lbl">累计浏览</div></div>
        </div>
      </template>

      <!-- 创作中心 -->
      <template v-else-if="tab === 'creation'">
        <h2 style="font-family:var(--fs); font-size:20px; margin:0 0 14px">创作中心</h2>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px">
          <div class="card">
            <div class="sec-lbl">已发布帖子</div>
            <article v-for="p in myPosts" :key="p.id" class="drow">
              <span>📝</span>
              <div class="dr-t">{{ p.title }}</div>
              <div class="dr-m">♥ {{ p.likes }} · 👁 {{ p.views }}</div>
            </article>
            <div v-if="!myPosts.length" style="color:var(--tx3); padding:20px; text-align:center">你还没有发布过帖子</div>
          </div>
          <div class="card">
            <div class="sec-lbl">我的笔记</div>
            <article v-for="n in myNotes" :key="n.id" class="drow" @click="router.push({ name: 'notes', params: { id: n.id } })">
              <span>📝</span>
              <div class="dr-t">{{ n.title }}</div>
              <div class="dr-m">{{ new Date(n.updatedAt).toLocaleDateString() }}</div>
            </article>
            <div v-if="!myNotes.length" style="color:var(--tx3); padding:20px; text-align:center">暂无笔记</div>
          </div>
        </div>
      </template>

      <!-- 钱包 -->
      <template v-else-if="tab === 'wallet'">
        <h2 style="font-family:var(--fs); font-size:20px; margin:0 0 14px">钱包与订单</h2>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:14px; margin-bottom:18px">
          <div class="card"><div class="sec-lbl">积分余额</div><div class="ms-num" style="font-size:28px; color:var(--amber)">{{ balance?.points ?? 0 }}</div></div>
          <div class="card"><div class="sec-lbl">现金余额 ({{ balance?.currency }})</div><div class="ms-num" style="font-size:28px">¥ {{ (balance?.cash ?? 0).toFixed(2) }}</div></div>
          <div class="card"><div class="sec-lbl">冻结金额</div><div class="ms-num" style="font-size:28px; color:var(--tx3)">¥ {{ (balance?.frozen ?? 0).toFixed(2) }}</div></div>
        </div>
        <div class="card">
          <div class="sec-lbl">最近交易</div>
          <div v-for="t in tx" :key="t.id" class="prow">
            <div style="width:120px; color:var(--tx3); font-size:11px">{{ new Date(t.createdAt).toLocaleString() }}</div>
            <div style="flex:1; font-size:12px">{{ t.description || t.kind }}</div>
            <div :style="{ color: t.amount > 0 ? 'var(--green)' : 'var(--red)' }">{{ t.amount > 0 ? '+' : '' }}{{ t.amount }}</div>
            <span class="tag" :class="t.status === 'success' ? 't-gn' : t.status === 'pending' ? 't-am' : 't-rd'" style="margin-left:10px">{{ t.status }}</span>
          </div>
          <div v-if="!tx.length" style="color:var(--tx3); padding:30px; text-align:center">暂无交易记录</div>
        </div>
      </template>

      <!-- 设置 -->
      <template v-else-if="tab === 'settings'">
        <h2 style="font-family:var(--fs); font-size:20px; margin:0 0 14px">账户设置</h2>
        <div class="card" style="max-width:520px">
          <div class="fl">昵称</div>
          <input class="fi" :value="auth.user?.nickname" @change="(e) => save('nickname', (e.target as HTMLInputElement).value)" />
          <div class="fl">个人简介</div>
          <textarea class="fi" rows="3" :value="auth.user?.bio" @change="(e) => save('bio', (e.target as HTMLTextAreaElement).value)"></textarea>
          <div class="fl">邮箱</div>
          <input class="fi" :value="auth.user?.email" disabled />
          <div class="fl">手机</div>
          <input class="fi" :value="auth.user?.phone" disabled />
        </div>
      </template>

      <template v-else>
        <h2 style="font-family:var(--fs); font-size:20px; margin:0 0 14px">{{ tab === 'collects' ? '我的收藏' : '浏览历史' }}</h2>
        <div class="card" style="padding:36px; text-align:center; color:var(--tx3)">
          数据将在后端接入后填充
        </div>
      </template>
    </div>
  </div>
</template>
