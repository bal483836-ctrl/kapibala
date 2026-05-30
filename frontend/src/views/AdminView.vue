<!-- 中文：管理后台总入口。聚合举报审核 / 服务审核 / 订单等管理 Tab，仅管理员或审核员可见。 -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { AdminApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import type { AdminReportItem, AdminServiceItem } from '@/api/endpoints'

const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

type Tab = 'reports' | 'services' | 'orders'
const activeTab = ref<Tab>('reports')

// ── Reports ───────────────────────────────────────────────────────────────────
const reportsLoading = ref(false)
const reports = ref<AdminReportItem[]>([])
const reportsTotal = ref(0)
const reportsPage = ref(1)
const reportsPageSize = 20
const reportStatusFilter = ref('')
const reportTypeFilter = ref('')

const reportDetailId = ref<string | null>(null)
const reportDetail = ref<(AdminReportItem & { targetPreview?: any }) | null>(null)
const reportDetailLoading = ref(false)
const reportActionLoading = ref(false)
const reportActionNote = ref('')
const reportActionChoice = ref<'in_review' | 'action_taken' | 'rejected'>('in_review')
const reportDisciplinaryAction = ref<'none' | 'unpublish' | 'soft_delete' | 'warn_author'>('none')

async function loadReports() {
  reportsLoading.value = true
  try {
    const q: Record<string, any> = { page: reportsPage.value, pageSize: reportsPageSize }
    if (reportStatusFilter.value) q.status = reportStatusFilter.value
    if (reportTypeFilter.value) q.targetType = reportTypeFilter.value
    const res = await AdminApi.reports(q)
    reports.value = res.items
    reportsTotal.value = res.total
  } catch (e: any) {
    ui.toast(e?.message || '加载举报列表失败', 'error')
  } finally {
    reportsLoading.value = false
  }
}

async function openReportDetail(id: string) {
  reportDetailId.value = id
  reportDetailLoading.value = true
  reportActionNote.value = ''
  reportActionChoice.value = 'in_review'
  reportDisciplinaryAction.value = 'none'
  try {
    reportDetail.value = await AdminApi.reportDetail(id)
  } catch (e: any) {
    ui.toast(e?.message || '加载举报详情失败', 'error')
    reportDetailId.value = null
  } finally {
    reportDetailLoading.value = false
  }
}

async function submitReportAction() {
  if (!reportDetailId.value || reportActionLoading.value) return
  reportActionLoading.value = true
  try {
    await AdminApi.reportAction(reportDetailId.value, {
      status: reportActionChoice.value,
      resolutionNote: reportActionNote.value.trim() || undefined,
      action: reportDisciplinaryAction.value,
    })
    ui.toast('举报处理成功', 'success')
    reportDetailId.value = null
    reportDetail.value = null
    await loadReports()
  } catch (e: any) {
    ui.toast(e?.message || '处理失败', 'error')
  } finally {
    reportActionLoading.value = false
  }
}

// ── Services ──────────────────────────────────────────────────────────────────
const servicesLoading = ref(false)
const services = ref<AdminServiceItem[]>([])
const servicesTotal = ref(0)
const servicesPage = ref(1)
const servicesPageSize = 20
const serviceReviewFilter = ref('pending')

const serviceActingId = ref<string | null>(null)
const serviceActionNote = ref('')
const serviceActionMode = ref<'approve' | 'reject' | null>(null)

async function loadServices() {
  servicesLoading.value = true
  try {
    const q: Record<string, any> = { page: servicesPage.value, pageSize: servicesPageSize }
    if (serviceReviewFilter.value) q.reviewStatus = serviceReviewFilter.value
    const res = await AdminApi.services(q)
    services.value = res.items
    servicesTotal.value = res.total
  } catch (e: any) {
    ui.toast(e?.message || '加载服务列表失败', 'error')
  } finally {
    servicesLoading.value = false
  }
}

function openServiceAction(id: string, mode: 'approve' | 'reject') {
  serviceActingId.value = id
  serviceActionMode.value = mode
  serviceActionNote.value = ''
}

async function submitServiceAction() {
  if (!serviceActingId.value || !serviceActionMode.value) return
  const id = serviceActingId.value
  const mode = serviceActionMode.value
  try {
    if (mode === 'approve') {
      await AdminApi.approveService(id, serviceActionNote.value.trim() || undefined)
      ui.toast('服务已通过审核', 'success')
    } else {
      if (!serviceActionNote.value.trim()) {
        ui.toast('拒绝时必须填写原因', 'error')
        return
      }
      await AdminApi.rejectService(id, serviceActionNote.value.trim())
      ui.toast('服务已拒绝', 'success')
    }
    serviceActingId.value = null
    serviceActionMode.value = null
    await loadServices()
  } catch (e: any) {
    ui.toast(e?.message || '操作失败', 'error')
  }
}

// ── Computed / Helpers ────────────────────────────────────────────────────────
const isAdmin = computed(() => {
  const role = String(auth.user?.role || '').toUpperCase()
  return role === 'ADMIN' || role === 'MODERATOR'
})

function statusLabel(status: string) {
  const map: Record<string, string> = {
    pending: '待处理', in_review: '审核中', action_taken: '已处理', rejected: '已驳回',
    active: '上架中', draft: 'Draft', rejected_svc: '已拒绝', approved: '已通过', pending_svc: '待审核',
  }
  return map[status] || status
}

function statusClass(status: string) {
  if (['active', 'action_taken', 'approved'].includes(status)) return 'pill-green'
  if (['in_review', 'pending', 'pending_svc'].includes(status)) return 'pill-orange'
  if (['rejected', 'rejected_svc'].includes(status)) return 'pill-red'
  return 'pill-gray'
}

function formatDate(v?: string | null) {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────
onMounted(async () => {
  if (!isAdmin.value) {
    ui.toast('无访问权限', 'error')
    router.replace('/')
    return
  }
  await Promise.allSettled([loadReports(), loadServices()])
})

watch(activeTab, (tab) => {
  if (tab === 'reports') loadReports()
  else if (tab === 'services') loadServices()
})

watch([reportStatusFilter, reportTypeFilter], () => {
  reportsPage.value = 1
  loadReports()
})

watch(serviceReviewFilter, () => {
  servicesPage.value = 1
  loadServices()
})
</script>

<template>
  <div class="admin-view">
    <div class="admin-shell">
      <header class="admin-header">
        <div class="admin-header-text">
          <div class="admin-kicker">ADMIN PANEL</div>
          <h1>后台管理</h1>
          <p>举报处理、服务审核、订单监控一站式管理台</p>
        </div>
      </header>

      <nav class="admin-tabs">
        <button
          v-for="tab in ([['reports', '举报处理'], ['services', '服务审核'], ['orders', '订单监控']] as [Tab, string][])"
          :key="tab[0]"
          class="tab-btn"
          :class="{ active: activeTab === tab[0] }"
          @click="activeTab = tab[0]"
        >
          {{ tab[1] }}
        </button>
      </nav>

      <!-- ── 举报处理 ── -->
      <section v-if="activeTab === 'reports'" class="admin-section">
        <div class="filter-row">
          <select v-model="reportStatusFilter" class="filter-select">
            <option value="">全部状态</option>
            <option value="pending">待处理</option>
            <option value="in_review">审核中</option>
            <option value="action_taken">已处理</option>
            <option value="rejected">已驳回</option>
          </select>
          <select v-model="reportTypeFilter" class="filter-select">
            <option value="">全部类型</option>
            <option value="post">帖子</option>
            <option value="service">服务</option>
            <option value="video">视频</option>
            <option value="model">模型</option>
            <option value="dataset">数据集</option>
            <option value="tool">工具</option>
            <option value="idea">Idea</option>
          </select>
          <span class="filter-count">共 {{ reportsTotal }} 条</span>
        </div>

        <div v-if="reportsLoading" class="loading-state">加载中…</div>

        <div v-else-if="reports.length === 0" class="empty-state">
          <div class="empty-icon">✅</div>
          <p>没有匹配的举报</p>
        </div>

        <div v-else class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>举报对象</th>
                <th>原因</th>
                <th>举报人</th>
                <th>状态</th>
                <th>时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in reports" :key="item.id">
                <td>
                  <span class="type-tag">{{ item.targetType }}</span>
                  <code class="id-code">{{ item.targetId.slice(-8) }}</code>
                </td>
                <td class="reason-cell">{{ item.reason }}</td>
                <td>{{ item.reporter?.nickname || '—' }}</td>
                <td><span class="status-pill" :class="statusClass(item.status)">{{ statusLabel(item.status) }}</span></td>
                <td class="date-cell">{{ formatDate(item.createdAt) }}</td>
                <td>
                  <button class="action-btn" @click="openReportDetail(item.id)">查看</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="pagination" v-if="reportsTotal > reportsPageSize">
          <button :disabled="reportsPage <= 1" class="page-btn" @click="reportsPage--; loadReports()">上一页</button>
          <span>{{ reportsPage }} / {{ Math.ceil(reportsTotal / reportsPageSize) }}</span>
          <button :disabled="reportsPage * reportsPageSize >= reportsTotal" class="page-btn" @click="reportsPage++; loadReports()">下一页</button>
        </div>
      </section>

      <!-- ── 服务审核 ── -->
      <section v-else-if="activeTab === 'services'" class="admin-section">
        <div class="filter-row">
          <select v-model="serviceReviewFilter" class="filter-select">
            <option value="">全部状态</option>
            <option value="pending">待审核</option>
            <option value="approved">已通过</option>
            <option value="rejected">已拒绝</option>
          </select>
          <span class="filter-count">共 {{ servicesTotal }} 条</span>
        </div>

        <div v-if="servicesLoading" class="loading-state">加载中…</div>

        <div v-else-if="services.length === 0" class="empty-state">
          <div class="empty-icon">✅</div>
          <p>没有待审核的服务</p>
        </div>

        <div v-else class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>服务标题</th>
                <th>分类</th>
                <th>定价</th>
                <th>发布人</th>
                <th>审核状态</th>
                <th>时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in services" :key="item.id">
                <td class="title-cell">
                  <span>{{ item.title }}</span>
                  <span v-if="item.reviewNote" class="review-note" :title="item.reviewNote">📋</span>
                </td>
                <td>{{ item.category || '—' }}</td>
                <td>¥{{ Number(item.price).toFixed(2) }}</td>
                <td>{{ item.author?.nickname || '—' }}</td>
                <td>
                  <span class="status-pill" :class="statusClass(item.reviewStatus || 'pending_svc')">
                    {{ statusLabel(item.reviewStatus || 'pending_svc') }}
                  </span>
                </td>
                <td class="date-cell">{{ formatDate(item.createdAt) }}</td>
                <td class="actions-cell">
                  <button
                    v-if="item.reviewStatus !== 'approved'"
                    class="action-btn action-btn-green"
                    @click="openServiceAction(item.id, 'approve')"
                  >通过</button>
                  <button
                    v-if="item.reviewStatus !== 'rejected'"
                    class="action-btn action-btn-red"
                    @click="openServiceAction(item.id, 'reject')"
                  >拒绝</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="pagination" v-if="servicesTotal > servicesPageSize">
          <button :disabled="servicesPage <= 1" class="page-btn" @click="servicesPage--; loadServices()">上一页</button>
          <span>{{ servicesPage }} / {{ Math.ceil(servicesTotal / servicesPageSize) }}</span>
          <button :disabled="servicesPage * servicesPageSize >= servicesTotal" class="page-btn" @click="servicesPage++; loadServices()">下一页</button>
        </div>
      </section>

      <!-- ── 订单监控（只读） ── -->
      <section v-else-if="activeTab === 'orders'" class="admin-section">
        <div class="empty-state orders-placeholder">
          <div class="empty-icon">📦</div>
          <h3>订单监控</h3>
          <p>可通过 <code>GET /services/orders?role=all</code> 聚合所有订单，本页留待后续开发。</p>
          <p>当前所有买家/卖家已可通过 <strong>消息中心 → 订单</strong> 进行履约，管理员可通过接受纠纷退款接口介入。</p>
        </div>
      </section>
    </div>

    <!-- ── 举报详情 Modal ── -->
    <Teleport to="body">
      <div v-if="reportDetailId" class="modal-mask" @click.self="reportDetailId = null; reportDetail = null">
        <div class="modal-box">
          <div class="modal-header">
            <h2>举报详情</h2>
            <button class="modal-close" @click="reportDetailId = null; reportDetail = null">✕</button>
          </div>

          <div v-if="reportDetailLoading" class="modal-loading">加载中…</div>

          <template v-else-if="reportDetail">
            <div class="detail-grid">
              <div class="detail-row">
                <span class="detail-label">举报对象</span>
                <span>{{ reportDetail.targetType }} / {{ reportDetail.targetId }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">举报原因</span>
                <span>{{ reportDetail.reason }}</span>
              </div>
              <div class="detail-row" v-if="reportDetail.detail">
                <span class="detail-label">补充说明</span>
                <span class="detail-text">{{ reportDetail.detail }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">举报人</span>
                <span>{{ reportDetail.reporter?.nickname || '—' }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">当前状态</span>
                <span class="status-pill" :class="statusClass(reportDetail.status)">{{ statusLabel(reportDetail.status) }}</span>
              </div>
              <div class="detail-row" v-if="reportDetail.targetPreview">
                <span class="detail-label">内容预览</span>
                <span class="detail-text">{{ reportDetail.targetPreview.title || reportDetail.targetPreview.id }}</span>
              </div>
            </div>

            <div v-if="!['action_taken', 'rejected'].includes(reportDetail.status)" class="modal-actions">
              <div class="form-group">
                <label class="form-label">处理结果</label>
                <div class="radio-group">
                  <label class="radio-item">
                    <input type="radio" v-model="reportActionChoice" value="in_review"> 转入审核
                  </label>
                  <label class="radio-item">
                    <input type="radio" v-model="reportActionChoice" value="action_taken"> 采纳举报
                  </label>
                  <label class="radio-item">
                    <input type="radio" v-model="reportActionChoice" value="rejected"> 驳回举报
                  </label>
                </div>
              </div>

              <div class="form-group" v-if="reportActionChoice === 'action_taken'">
                <label class="form-label">处置措施</label>
                <div class="radio-group">
                  <label class="radio-item">
                    <input type="radio" v-model="reportDisciplinaryAction" value="none"> 仅记录
                  </label>
                  <label class="radio-item">
                    <input type="radio" v-model="reportDisciplinaryAction" value="unpublish"> 下架内容
                  </label>
                  <label class="radio-item">
                    <input type="radio" v-model="reportDisciplinaryAction" value="soft_delete"> 软删除
                  </label>
                  <label class="radio-item">
                    <input type="radio" v-model="reportDisciplinaryAction" value="warn_author"> 警告作者
                  </label>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">处理备注（可选）</label>
                <textarea v-model="reportActionNote" class="form-textarea" placeholder="向举报人说明处理结果…"></textarea>
              </div>

              <div class="modal-footer">
                <button class="secondary-btn" @click="reportDetailId = null; reportDetail = null">取消</button>
                <button class="primary-btn" :disabled="reportActionLoading" @click="submitReportAction">
                  {{ reportActionLoading ? '提交中…' : '确认处理' }}
                </button>
              </div>
            </div>

            <div v-else class="modal-footer">
              <p class="closed-note">此举报已结案，无法再次处理。</p>
              <button class="secondary-btn" @click="reportDetailId = null; reportDetail = null">关闭</button>
            </div>
          </template>
        </div>
      </div>
    </Teleport>

    <!-- ── 服务审核确认 Modal ── -->
    <Teleport to="body">
      <div v-if="serviceActingId" class="modal-mask" @click.self="serviceActingId = null; serviceActionMode = null">
        <div class="modal-box modal-box-sm">
          <div class="modal-header">
            <h2>{{ serviceActionMode === 'approve' ? '通过审核' : '拒绝服务' }}</h2>
            <button class="modal-close" @click="serviceActingId = null; serviceActionMode = null">✕</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label class="form-label">{{ serviceActionMode === 'approve' ? '审核备注（可选）' : '拒绝原因（必填）' }}</label>
              <textarea
                v-model="serviceActionNote"
                class="form-textarea"
                :placeholder="serviceActionMode === 'approve' ? '填写给作者的审核意见…' : '请说明拒绝原因，将通知作者…'"
              ></textarea>
            </div>
            <div class="modal-footer">
              <button class="secondary-btn" @click="serviceActingId = null; serviceActionMode = null">取消</button>
              <button
                class="primary-btn"
                :class="{ 'primary-btn-danger': serviceActionMode === 'reject' }"
                @click="submitServiceAction"
              >
                {{ serviceActionMode === 'approve' ? '确认通过' : '确认拒绝' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.admin-view {
  min-height: calc(100vh - 64px);
  padding: 28px 18px 60px;
  background:
    radial-gradient(circle at top left, rgba(91, 141, 239, 0.10), transparent 28%),
    radial-gradient(circle at bottom right, rgba(239, 143, 107, 0.08), transparent 30%),
    var(--bg);
}

.admin-shell {
  max-width: 1240px;
  margin: 0 auto;
}

.admin-header {
  margin-bottom: 24px;
}

.admin-kicker {
  font-size: 11px;
  letter-spacing: 0.2em;
  color: var(--tx3);
  text-transform: uppercase;
  margin-bottom: 6px;
}

.admin-header h1 {
  margin: 0 0 6px;
  font-size: 28px;
  color: var(--tx);
}

.admin-header p {
  margin: 0;
  color: var(--tx2);
  font-size: 14px;
}

.admin-tabs {
  display: flex;
  gap: 6px;
  margin-bottom: 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  padding-bottom: 0;
}

.tab-btn {
  padding: 10px 18px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--tx2);
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  transition: color 0.2s, border-color 0.2s;
  margin-bottom: -1px;
}

.tab-btn.active {
  color: var(--tx);
  border-bottom-color: #ef8f6b;
}

.tab-btn:hover:not(.active) {
  color: var(--tx);
}

.admin-section {
  animation: fadeIn 0.2s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

.filter-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.filter-select {
  height: 36px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--tx);
  font-size: 13px;
  cursor: pointer;
}

.filter-count {
  margin-left: auto;
  color: var(--tx3);
  font-size: 13px;
}

.loading-state {
  padding: 40px;
  text-align: center;
  color: var(--tx3);
}

.empty-state {
  padding: 60px 24px;
  text-align: center;
  color: var(--tx2);
}

.empty-icon {
  font-size: 40px;
  margin-bottom: 12px;
}

.empty-state p {
  margin: 6px 0;
  line-height: 1.7;
}

.orders-placeholder h3 {
  margin: 0 0 10px;
  color: var(--tx);
}

.admin-table-wrap {
  overflow-x: auto;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.admin-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.admin-table th {
  padding: 12px 14px;
  text-align: left;
  background: rgba(255, 255, 255, 0.03);
  color: var(--tx3);
  font-weight: 500;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  white-space: nowrap;
}

.admin-table td {
  padding: 11px 14px;
  color: var(--tx);
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  vertical-align: middle;
}

.admin-table tr:last-child td {
  border-bottom: 0;
}

.admin-table tr:hover td {
  background: rgba(255, 255, 255, 0.02);
}

.type-tag {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--tx3);
  font-size: 11px;
  margin-right: 6px;
  text-transform: uppercase;
}

.id-code {
  font-size: 11px;
  font-family: monospace;
  color: var(--tx3);
}

.reason-cell {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title-cell {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.review-note {
  margin-left: 6px;
  cursor: help;
}

.date-cell {
  white-space: nowrap;
  color: var(--tx2);
  font-size: 12px;
}

.actions-cell {
  white-space: nowrap;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}

.pill-green { background: rgba(16, 185, 129, 0.15); color: #6ee7b7; }
.pill-orange { background: rgba(239, 143, 107, 0.16); color: #f6b26c; }
.pill-red { background: rgba(239, 68, 68, 0.14); color: #fca5a5; }
.pill-gray { background: rgba(148, 163, 184, 0.12); color: #d9e1ea; }

.action-btn {
  height: 28px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--tx);
  cursor: pointer;
  font-size: 12px;
  margin-right: 4px;
  transition: background 0.15s;
}

.action-btn:hover { background: rgba(255, 255, 255, 0.08); }
.action-btn-green { border-color: rgba(16, 185, 129, 0.3); color: #6ee7b7; }
.action-btn-green:hover { background: rgba(16, 185, 129, 0.1); }
.action-btn-red { border-color: rgba(239, 68, 68, 0.3); color: #fca5a5; }
.action-btn-red:hover { background: rgba(239, 68, 68, 0.1); }

.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin-top: 18px;
  color: var(--tx2);
  font-size: 13px;
}

.page-btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--tx);
  cursor: pointer;
}

.page-btn:disabled { opacity: 0.4; cursor: not-allowed; }

/* Modal */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 20px;
}

.modal-box {
  width: 100%;
  max-width: 560px;
  max-height: 80vh;
  overflow-y: auto;
  background: linear-gradient(180deg, rgba(26, 28, 33, 0.99), rgba(17, 19, 24, 0.99));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 20px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}

.modal-box-sm {
  max-width: 420px;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 20px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.modal-header h2 {
  margin: 0;
  font-size: 18px;
  color: var(--tx);
}

.modal-close {
  background: transparent;
  border: 0;
  color: var(--tx3);
  cursor: pointer;
  font-size: 18px;
  padding: 0;
  line-height: 1;
}

.modal-body,
.modal-actions {
  padding: 18px 20px;
}

.modal-loading {
  padding: 32px;
  text-align: center;
  color: var(--tx3);
}

.detail-grid {
  padding: 18px 20px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.detail-label {
  min-width: 80px;
  color: var(--tx3);
  font-size: 12px;
  padding-top: 2px;
  flex-shrink: 0;
}

.detail-text {
  color: var(--tx2);
  line-height: 1.6;
  font-size: 13px;
}

.form-group {
  margin-bottom: 14px;
}

.form-label {
  display: block;
  font-size: 12px;
  color: var(--tx3);
  margin-bottom: 6px;
}

.radio-group {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}

.radio-item {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--tx);
  cursor: pointer;
}

.form-textarea {
  width: 100%;
  min-height: 90px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
  color: var(--tx);
  font-size: 13px;
  resize: vertical;
  box-sizing: border-box;
}

.modal-footer {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  padding: 14px 20px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  margin-top: 6px;
}

.closed-note {
  color: var(--tx3);
  font-size: 13px;
  margin: 0;
}

.primary-btn, .secondary-btn {
  height: 38px;
  padding: 0 16px;
  border-radius: 10px;
  border: 0;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}

.primary-btn {
  background: linear-gradient(135deg, #ef8f6b, #d96a42);
  color: #1b120e;
}

.primary-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.primary-btn-danger {
  background: linear-gradient(135deg, #ef4444, #b91c1c) !important;
  color: #fff !important;
}

.secondary-btn {
  background: rgba(255, 255, 255, 0.05);
  color: var(--tx);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
</style>
