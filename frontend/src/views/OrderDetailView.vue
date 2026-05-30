<!-- 中文：订单详情视图。买卖双方查看订单进度、需求/交付物、操作交付与确认。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MessageCenterApi, ServiceApi } from '@/api/endpoints'
import { useInboxStore } from '@/stores/inbox'
import { useUiStore } from '@/stores/ui'
import type { ServiceOrderDetail } from '@/types'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()
const inbox = useInboxStore()

const loading = ref(false)
const acting = ref(false)
const order = ref<ServiceOrderDetail | null>(null)
const deliverable = ref('')
const review = ref('')

const orderId = computed(() => String(route.params.id || ''))
const isBuyer = computed(() => !!order.value && order.value.buyerId !== order.value.counterpart.id)
const canDeliver = computed(() => !!order.value?.canDeliver)
const canConfirm = computed(() => !!order.value?.canConfirm)
const pageTitle = computed(() => order.value ? `订单 #${order.value.id.slice(-8)}` : '订单详情')

function formatDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function statusClass(status?: string) {
  switch (status) {
    case 'completed':
      return 'is-success'
    case 'in_progress':
    case 'confirmed':
      return 'is-active'
    case 'cancelled':
    case 'refunded':
      return 'is-danger'
    default:
      return 'is-pending'
  }
}

async function loadOrder() {
  if (!orderId.value) return
  loading.value = true
  try {
    const result = await ServiceApi.orderDetail(orderId.value)
    order.value = result.order
    deliverable.value = result.order.deliverable || ''
  } catch (error: any) {
    ui.toast(error?.message || '订单加载失败', 'error')
    order.value = null
  } finally {
    loading.value = false
  }
}

async function submitDeliver() {
  if (!order.value || !deliverable.value.trim() || acting.value) return
  acting.value = true
  try {
    await MessageCenterApi.deliverOrder(order.value.id, deliverable.value.trim())
    await Promise.allSettled([loadOrder(), inbox.hydrate(true)])
    ui.toast('已提交交付说明', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '提交交付失败', 'error')
  } finally {
    acting.value = false
  }
}

async function confirmOrder() {
  if (!order.value || acting.value) return
  acting.value = true
  try {
    await MessageCenterApi.confirmOrder(order.value.id, {
      rating: 5,
      review: review.value.trim() || undefined
    })
    await Promise.allSettled([loadOrder(), inbox.hydrate(true)])
    ui.toast('已确认收货', 'success')
  } catch (error: any) {
    ui.toast(error?.message || '确认收货失败', 'error')
  } finally {
    acting.value = false
  }
}

function backToProfile() {
  router.push('/profile/messages')
}

onMounted(loadOrder)
watch(orderId, () => {
  loadOrder()
})
</script>

<template>
  <div class="order-view">
    <div class="order-shell">
      <div class="order-breadcrumb">
        <button class="ghost-btn" @click="router.back()">← 返回</button>
        <span>/</span>
        <button class="ghost-btn" @click="backToProfile">消息中心</button>
        <span>/</span>
        <strong>{{ pageTitle }}</strong>
      </div>

      <div v-if="loading" class="order-loading">正在加载订单详情…</div>

      <template v-else-if="order">
        <section class="order-hero card-panel">
          <div class="order-hero-main">
            <div class="order-hero-label">SERVICE ORDER</div>
            <h1>{{ pageTitle }}</h1>
            <p>这里展示当前服务订单的真实履约状态、需求说明、交付内容与后续动作，供买卖双方持续跟进。</p>
            <div class="order-meta-row">
              <span class="status-pill" :class="statusClass(order.status)">{{ order.statusLabel }}</span>
              <span>创建于 {{ formatDate(order.createdAt) }}</span>
              <span>最近更新 {{ formatDate(order.updatedAt) }}</span>
            </div>
          </div>
          <div class="order-price-box">
            <div class="order-price-label">交易金额</div>
            <div class="order-price-value">¥ {{ Number(order.amount || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</div>
            <div class="order-price-sub">服务标价 ¥ {{ Number(order.service.price || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</div>
          </div>
        </section>

        <section class="order-grid">
          <article class="card-panel order-summary-card">
            <div class="section-kicker">ORDER SNAPSHOT</div>
            <div class="order-service-row">
              <div class="order-service-cover">
                <img v-if="order.service.cover" :src="order.service.cover" :alt="order.service.title">
                <span v-else>🧩</span>
              </div>
              <div class="order-service-copy">
                <h2>{{ order.service.title }}</h2>
                <p>{{ order.service.category }} · 当前服务状态 {{ order.service.status }}</p>
              </div>
            </div>
            <div class="order-facts">
              <div>
                <span>买家</span>
                <strong>{{ order.buyer.name }}</strong>
              </div>
              <div>
                <span>卖家</span>
                <strong>{{ order.seller.name }}</strong>
              </div>
              <div>
                <span>当前查看角色</span>
                <strong>{{ canConfirm ? '买家视角' : canDeliver ? '卖家视角' : '历史订单视角' }}</strong>
              </div>
              <div>
                <span>完成时间</span>
                <strong>{{ formatDate(order.completedAt) }}</strong>
              </div>
            </div>
          </article>

          <article class="card-panel order-content-card">
            <div class="section-kicker">REQUIREMENT</div>
            <h3>需求说明</h3>
            <p>{{ order.requirement || '买家尚未补充详细需求，可通过消息中心继续沟通。' }}</p>
            <div class="divider"></div>
            <div class="section-kicker">DELIVERABLE</div>
            <h3>交付说明</h3>
            <p>{{ order.deliverable || '当前还没有交付说明，待卖家补充后会在此回显。' }}</p>
          </article>
        </section>

        <section class="order-actions-grid">
          <article class="card-panel order-action-card" v-if="canDeliver">
            <div class="section-kicker">SELLER ACTION</div>
            <h3>提交交付内容</h3>
            <p>补充本次服务交付、部署说明、附件位置或后续协作建议，提交后买家会在消息中心收到进度更新。</p>
            <textarea v-model="deliverable" class="order-textarea" placeholder="例如：已完成部署、仓库地址、文档链接、下一步联调说明等"></textarea>
            <div class="action-row">
              <button class="primary-btn" :disabled="acting || !deliverable.trim()" @click="submitDeliver">{{ acting ? '提交中…' : '提交交付' }}</button>
            </div>
          </article>

          <article class="card-panel order-action-card" v-if="canConfirm">
            <div class="section-kicker">BUYER ACTION</div>
            <h3>确认收货</h3>
            <p>确认交付物无误后，可在这里完成收货并触发结算。默认会附带一条五星好评，你也可以补充一句简短评价。</p>
            <textarea v-model="review" class="order-textarea" placeholder="可选：补充一句评价，帮助后续服务沉淀口碑"></textarea>
            <div class="action-row">
              <button class="primary-btn" :disabled="acting" @click="confirmOrder">{{ acting ? '提交中…' : '确认收货并结算' }}</button>
            </div>
          </article>

          <article class="card-panel order-action-card">
            <div class="section-kicker">FOLLOW-UP</div>
            <h3>继续沟通</h3>
            <p>如果仍需补充需求、修改交付说明或处理售后，可回到消息中心订单卡片，通过私信与订单双入口继续跟进。</p>
            <div class="action-row action-row-wrap">
              <button class="secondary-btn" @click="backToProfile">回消息中心</button>
              <button class="secondary-btn" @click="router.push(`/plaza/services/${order.service.id}`)">查看服务详情</button>
            </div>
          </article>
        </section>
      </template>

      <div v-else class="order-empty card-panel">
        <h2>订单不存在或你无权查看</h2>
        <p>可能是订单编号无效、你尚未登录对应账号，或当前订单已被清理。你可以返回消息中心重新打开订单通知。</p>
        <button class="primary-btn" @click="backToProfile">返回消息中心</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.order-view {
  min-height: calc(100vh - 64px);
  padding: 28px 18px 48px;
  background:
    radial-gradient(circle at top left, rgba(239, 143, 107, 0.12), transparent 28%),
    radial-gradient(circle at top right, rgba(91, 141, 239, 0.12), transparent 30%),
    var(--bg);
}

.order-shell {
  max-width: 1180px;
  margin: 0 auto;
}

.order-breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--tx3);
  font-size: 12px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}

.ghost-btn {
  border: 0;
  background: transparent;
  color: var(--tx2);
  cursor: pointer;
  padding: 0;
}

.card-panel {
  background: linear-gradient(180deg, rgba(26, 28, 33, 0.98), rgba(17, 19, 24, 0.98));
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 18px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28);
}

.order-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) 280px;
  gap: 18px;
  padding: 24px;
  margin-bottom: 18px;
}

.order-hero-label,
.section-kicker {
  font-size: 11px;
  letter-spacing: 0.22em;
  color: var(--tx3);
  text-transform: uppercase;
}

.order-hero h1,
.order-content-card h3,
.order-action-card h3,
.order-summary-card h2 {
  margin: 10px 0 8px;
  color: var(--tx);
}

.order-hero p,
.order-content-card p,
.order-action-card p {
  margin: 0;
  color: var(--tx2);
  line-height: 1.75;
}

.order-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
  color: var(--tx3);
  font-size: 12px;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 82px;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: rgba(148, 163, 184, 0.12);
  color: #d9e1ea;
}

.status-pill.is-success {
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
}

.status-pill.is-active {
  background: rgba(239, 143, 107, 0.16);
  color: #f6b26c;
}

.status-pill.is-danger {
  background: rgba(239, 68, 68, 0.14);
  color: #fca5a5;
}

.order-price-box {
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.05);
  padding: 18px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.order-price-label,
.order-facts span {
  color: var(--tx3);
  font-size: 12px;
}

.order-price-value {
  margin-top: 8px;
  font-size: 30px;
  font-weight: 700;
  color: #f6c07d;
}

.order-price-sub {
  margin-top: 6px;
  font-size: 12px;
  color: var(--tx2);
}

.order-grid,
.order-actions-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  margin-bottom: 18px;
}

.order-summary-card,
.order-content-card,
.order-action-card,
.order-empty {
  padding: 20px;
}

.order-service-row {
  display: flex;
  gap: 14px;
  align-items: center;
  margin-top: 12px;
}

.order-service-cover {
  width: 72px;
  height: 72px;
  border-radius: 16px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30px;
}

.order-service-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.order-service-copy p {
  margin-top: 4px;
  color: var(--tx2);
}

.order-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 18px;
}

.order-facts strong {
  display: block;
  margin-top: 6px;
  color: var(--tx);
  font-size: 14px;
}

.divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.06);
  margin: 18px 0;
}

.order-textarea {
  width: 100%;
  min-height: 120px;
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
  color: var(--tx);
  resize: vertical;
}

.action-row {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.action-row-wrap {
  flex-wrap: wrap;
}

.primary-btn,
.secondary-btn {
  height: 42px;
  padding: 0 16px;
  border-radius: 12px;
  border: 0;
  cursor: pointer;
  font-weight: 600;
}

.primary-btn {
  background: linear-gradient(135deg, #ef8f6b, #d96a42);
  color: #1b120e;
}

.primary-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.secondary-btn {
  background: rgba(255, 255, 255, 0.05);
  color: var(--tx);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.order-loading,
.order-empty {
  padding: 36px 24px;
  text-align: center;
  color: var(--tx2);
}

.order-empty h2 {
  margin: 0 0 10px;
  color: var(--tx);
}

.order-empty p {
  margin: 0 0 18px;
  line-height: 1.7;
}

@media (max-width: 960px) {
  .order-hero,
  .order-grid,
  .order-actions-grid {
    grid-template-columns: 1fr;
  }
}
</style>
