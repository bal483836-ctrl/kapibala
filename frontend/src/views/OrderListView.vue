<!-- 中文：我的订单列表视图。区分买家/卖家 Tab，展示订单状态。 -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ServiceApi } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import type { ServiceOrderDetail } from '@/types'

type OrderFilterKey = 'all' | 'ongoing' | 'pending_receipt' | 'completed' | 'cancelled'

const router = useRouter()
const ui = useUiStore()
const auth = useAuthStore()

const loading = ref(false)
const orders = ref<ServiceOrderDetail[]>([])
const activeFilter = ref<OrderFilterKey>('all')

const filterOptions: Array<{ key: OrderFilterKey; label: string; hint: string }> = [
  { key: 'all', label: '全部', hint: '展示全部订单' },
  { key: 'ongoing', label: '进行中', hint: '待确认 / 已确认' },
  { key: 'pending_receipt', label: '待收货', hint: '卖家已交付，等待买家确认' },
  { key: 'completed', label: '已完成', hint: '已确认收货并结算完成' },
  { key: 'cancelled', label: '已取消', hint: '取消 / 退款 / 驳回' },
]

function formatDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatRelativeTime(value?: string | null) {
  if (!value) return '刚刚'
  const ts = new Date(value).getTime()
  if (Number.isNaN(ts)) return value
  const diff = Date.now() - ts
  const hour = 60 * 60 * 1000
  const day = 24 * hour
  if (diff < hour) return `${Math.max(1, Math.floor(diff / (60 * 1000)))} 分钟前`
  if (diff < day) return `${Math.max(1, Math.floor(diff / hour))} 小时前`
  if (diff < day * 7) return `${Math.max(1, Math.floor(diff / day))} 天前`
  return formatDate(value)
}

function statusBucket(order: ServiceOrderDetail): OrderFilterKey {
  if (['cancelled', 'refunded'].includes(order.status)) return 'cancelled'
  if (order.status === 'completed') return 'completed'
  if (order.status === 'in_progress') return 'pending_receipt'
  return 'ongoing'
}

function roleLabel(order: ServiceOrderDetail) {
  return order.buyerId === auth.user?.id ? '我是买家' : '我是卖家'
}

function counterpartLabel(order: ServiceOrderDetail) {
  return order.buyerId === auth.user?.id ? '服务商' : '买家'
}

const filteredOrders = computed(() => {
  if (activeFilter.value === 'all') return orders.value
  return orders.value.filter((order) => statusBucket(order) === activeFilter.value)
})

const summaryCards = computed(() => {
  const countBy = (key: OrderFilterKey) => orders.value.filter((order) => statusBucket(order) === key).length
  return [
    { label: '进行中', value: countBy('ongoing') },
    { label: '待收货', value: countBy('pending_receipt') },
    { label: '已完成', value: countBy('completed') },
    { label: '已取消', value: countBy('cancelled') },
  ]
})

async function loadOrders() {
  loading.value = true
  try {
    const result = await ServiceApi.orderList({ role: 'all', take: 50 })
    orders.value = result.items || []
  } catch (error: any) {
    ui.toast(error?.message || '订单列表加载失败', 'warning')
    orders.value = []
  } finally {
    loading.value = false
  }
}

function openOrder(orderId: string) {
  router.push(`/orders/${orderId}`)
}

function backToProfile() {
  router.push('/profile/messages')
}

onMounted(() => {
  loadOrders()
})
</script>

<template>
  <div class="order-list-page">
    <div class="order-list-shell">
      <section class="order-hero card-panel">
        <div class="order-hero-top">
          <button class="ghost-btn" @click="backToProfile()">← 返回消息中心</button>
          <button class="ghost-btn" @click="loadOrders()">刷新列表</button>
        </div>
        <div class="order-hero-grid">
          <div>
            <div class="hero-kicker">MY ORDERS</div>
            <h1>我的订单</h1>
            <p>这里集中展示你在服务市场中的全部订单，可按状态快速筛选，并直接进入真实履约详情页继续交付、确认收货或查看历史结果。</p>
          </div>
          <div class="hero-summary-grid">
            <div v-for="card in summaryCards" :key="card.label" class="hero-summary-card">
              <span>{{ card.label }}</span>
              <strong>{{ card.value }}</strong>
            </div>
          </div>
        </div>
      </section>

      <section class="order-filter-bar card-panel">
        <button
          v-for="item in filterOptions"
          :key="item.key"
          class="filter-chip"
          :class="{ active: activeFilter === item.key }"
          @click="activeFilter = item.key"
        >
          <span>{{ item.label }}</span>
          <small>{{ item.hint }}</small>
        </button>
      </section>

      <section v-if="loading" class="order-state card-panel">
        正在同步订单列表…
      </section>

      <section v-else-if="filteredOrders.length" class="order-list-grid">
        <article v-for="order in filteredOrders" :key="order.id" class="order-card card-panel" @click="openOrder(order.id)">
          <div class="order-card-head">
            <div>
              <div class="order-card-title">{{ order.service.title }}</div>
              <div class="order-card-subtitle">订单号 #{{ order.id.slice(-8) }} · {{ roleLabel(order) }}</div>
            </div>
            <span class="order-status-pill" :class="statusBucket(order)">{{ order.statusLabel }}</span>
          </div>

          <div class="order-card-grid">
            <div class="info-cell">
              <span>对方角色</span>
              <strong>{{ counterpartLabel(order) }}：{{ order.counterpart.name }}</strong>
            </div>
            <div class="info-cell">
              <span>订单金额</span>
              <strong>¥{{ order.amount }}</strong>
            </div>
            <div class="info-cell">
              <span>最近更新</span>
              <strong>{{ formatRelativeTime(order.updatedAt) }}</strong>
            </div>
            <div class="info-cell">
              <span>服务分类</span>
              <strong>{{ order.service.category || '未分类' }}</strong>
            </div>
          </div>

          <div class="order-copy-block">
            <div>
              <span>需求说明</span>
              <p>{{ order.requirement || '买家尚未补充需求说明。' }}</p>
            </div>
            <div>
              <span>交付内容</span>
              <p>{{ order.deliverable || '当前还没有交付说明。' }}</p>
            </div>
          </div>

          <div class="order-card-foot">
            <div class="order-meta">创建于 {{ formatDate(order.createdAt) }}</div>
            <button class="primary-btn">查看订单详情</button>
          </div>
        </article>
      </section>

      <section v-else class="order-state card-panel empty">
        <div class="empty-icon">📭</div>
        <h2>{{ activeFilter === 'all' ? '暂无订单' : `当前没有“${filterOptions.find((item) => item.key === activeFilter)?.label || '该状态'}”订单` }}</h2>
        <p>你可以返回广场继续下单，也可以稍后再回来查看最新履约进展。</p>
        <div class="empty-actions">
          <button class="primary-btn" @click="router.push('/plaza')">去广场看看</button>
          <button class="ghost-btn" @click="activeFilter = 'all'">查看全部订单</button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.order-list-page{flex:1;min-width:0;width:100%;height:100%;overflow:auto;background:var(--bg)}
.order-list-shell{max-width:1120px;margin:0 auto;padding:28px 18px 40px;display:flex;flex-direction:column;gap:18px}
.card-panel{border:1px solid var(--line);background:var(--card);border-radius:22px;box-shadow:var(--shadow)}
.order-hero{padding:24px}
.order-hero-top{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px}
.hero-kicker{font-size:12px;letter-spacing:.24em;text-transform:uppercase;color:var(--brand)}
.order-hero h1{margin:10px 0 12px;font-size:36px;line-height:1.1;color:var(--tx)}
.order-hero p{margin:0;max-width:720px;color:var(--tx3);line-height:1.85}
.order-hero-grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(280px,.9fr);gap:20px;align-items:end}
.hero-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.hero-summary-card{border:1px solid var(--line);border-radius:18px;padding:14px 16px;background:var(--soft);display:flex;flex-direction:column;gap:6px}
.hero-summary-card span{font-size:12px;color:var(--tx3)}
.hero-summary-card strong{font-size:28px;color:var(--tx)}
.order-filter-bar{padding:12px;display:flex;gap:10px;flex-wrap:wrap}
.filter-chip{border:1px solid var(--line);background:var(--soft);color:var(--tx);border-radius:18px;padding:12px 14px;display:flex;flex-direction:column;align-items:flex-start;gap:4px;cursor:pointer;transition:all .18s ease}
.filter-chip span{font-size:14px;font-weight:700}
.filter-chip small{font-size:11px;color:var(--tx3)}
.filter-chip.active{border-color:var(--brand);background:rgba(124,92,255,.12);box-shadow:0 10px 24px rgba(124,92,255,.12)}
.order-state{padding:28px;color:var(--tx3);text-align:center}
.order-state.empty{display:flex;flex-direction:column;align-items:center;gap:12px}
.empty-icon{font-size:34px}
.empty-actions{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
.order-list-grid{display:grid;gap:16px}
.order-card{padding:20px;cursor:pointer;transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
.order-card:hover{transform:translateY(-2px);border-color:rgba(124,92,255,.22);box-shadow:0 18px 40px rgba(15,23,42,.08)}
.order-card-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
.order-card-title{font-size:24px;font-weight:700;color:var(--tx)}
.order-card-subtitle{margin-top:6px;font-size:12px;color:var(--tx3)}
.order-status-pill{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;padding:8px 12px;font-size:12px;font-weight:700;border:1px solid transparent;white-space:nowrap}
.order-status-pill.ongoing{background:rgba(14,165,233,.12);border-color:rgba(14,165,233,.18);color:#0ea5e9}
.order-status-pill.pending_receipt{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.18);color:#d97706}
.order-status-pill.completed{background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.18);color:#16a34a}
.order-status-pill.cancelled{background:rgba(239,68,68,.12);border-color:rgba(239,68,68,.18);color:#dc2626}
.order-card-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:16px}
.info-cell{border:1px solid var(--line);border-radius:16px;padding:12px 14px;background:var(--soft);display:flex;flex-direction:column;gap:6px}
.info-cell span{font-size:11px;color:var(--tx3)}
.info-cell strong{font-size:14px;color:var(--tx)}
.order-copy-block{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
.order-copy-block>div{border:1px solid var(--line);border-radius:16px;padding:14px;background:rgba(255,255,255,.02)}
.order-copy-block span{display:block;font-size:11px;color:var(--tx3);margin-bottom:8px}
.order-copy-block p{margin:0;color:var(--tx2);line-height:1.75;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.order-card-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:16px}
.order-meta{font-size:12px;color:var(--tx3)}
.primary-btn,.ghost-btn{border:none;border-radius:999px;padding:11px 16px;cursor:pointer;transition:transform .18s ease,opacity .18s ease}
.primary-btn{background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;font-weight:700}
.ghost-btn{background:var(--soft);color:var(--tx)}
.primary-btn:hover,.ghost-btn:hover{transform:translateY(-1px);opacity:.92}
@media (max-width: 960px){
  .order-hero-grid,.order-card-grid,.order-copy-block{grid-template-columns:1fr}
}
@media (max-width: 640px){
  .order-list-shell{padding:18px 12px 28px}
  .order-hero h1{font-size:28px}
  .order-card-head,.order-card-foot,.order-hero-top{flex-direction:column;align-items:flex-start}
  .primary-btn,.ghost-btn{width:100%;justify-content:center}
}
</style>
