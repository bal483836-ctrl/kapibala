<!-- 中文：全局举报弹窗。选择举报原因并提交至后端审核。 -->
<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { ReportApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

// ── 类型定义 ──────────────────────────────────────────────
export type ReportTargetType = 'post' | 'model' | 'dataset' | 'tool' | 'skill' | 'mcp' | 'video' | 'service' | 'idea'

export interface ReportTarget {
  targetType: ReportTargetType
  targetId: string
  targetTitle?: string
}

// ── Props & Emits ──────────────────────────────────────────
const props = withDefaults(defineProps<{
  modelValue: boolean
  target: ReportTarget | null
}>(), {
  target: null,
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'submitted', result: { id: string; duplicated: boolean }): void
}>()

const auth = useAuthStore()
const ui = useUiStore()

// ── 举报原因预设 ──────────────────────────────────────────
const REASON_OPTIONS = [
  { label: '垃圾广告', value: '垃圾广告' },
  { label: '侵权内容', value: '侵权内容' },
  { label: '违规违法', value: '违规违法' },
  { label: '色情低俗', value: '色情低俗' },
  { label: '虚假信息', value: '虚假信息' },
  { label: '恶意骚扰', value: '恶意骚扰' },
  { label: '其他原因', value: '' },
]

// ── 表单状态 ──────────────────────────────────────────────
const selectedReason = ref('')
const customReason = ref('')
const detail = ref('')
const submitting = ref(false)
const submitted = ref(false)
const submitResult = ref<{ id: string; duplicated: boolean } | null>(null)

// 是否选择了"其他原因"（value 为空字符串的选项）
const isCustomReason = computed(() => {
  return REASON_OPTIONS.some(o => o.value === '' && selectedReason.value === '__custom__')
})

// 最终提交的 reason
const finalReason = computed(() => {
  if (selectedReason.value === '__custom__') return customReason.value.trim()
  return selectedReason.value
})

// 是否可以提交
const canSubmit = computed(() => {
  if (!props.target) return false
  if (!finalReason.value || finalReason.value.length < 2) return false
  if (submitting.value) return false
  return true
})

// 目标类型中文映射
const targetTypeLabel = computed(() => {
  if (!props.target) return '内容'
  const map: Record<string, string> = {
    post: '帖子', model: '模型', dataset: '数据集', tool: '工具',
    skill: 'Skill', mcp: 'MCP 服务', video: '视频', service: '服务', idea: '想法',
  }
  return map[props.target.targetType] || '内容'
})

// ── 监听弹窗开关，重置表单 ─────────────────────────────────
watch(() => props.modelValue, (open) => {
  if (open) {
    resetForm()
  }
})

function resetForm() {
  selectedReason.value = ''
  customReason.value = ''
  detail.value = ''
  submitting.value = false
  submitted.value = false
  submitResult.value = null
}

function close() {
  emit('update:modelValue', false)
}

function selectReason(option: typeof REASON_OPTIONS[number]) {
  if (option.value === '') {
    selectedReason.value = '__custom__'
  } else {
    selectedReason.value = option.value
  }
}

// ── 提交举报 ──────────────────────────────────────────────
async function doSubmit() {
  if (!canSubmit.value || !props.target) return

  if (!auth.isLoggedIn) {
    close()
    ui.openLogin()
    return
  }

  submitting.value = true
  try {
    const result = await ReportApi.submit({
      targetType: props.target.targetType as any,
      targetId: props.target.targetId,
      reason: finalReason.value,
      detail: detail.value.trim() || undefined,
    })
    submitted.value = true
    submitResult.value = { id: result.id, duplicated: !!result.duplicated }
    emit('submitted', submitResult.value)
  } catch (error: any) {
    ui.toast(error?.message || '举报提交失败，请稍后重试', 'error')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <transition name="report-modal-fade">
      <div v-if="modelValue" class="report-overlay" @click.self="close">
        <transition name="report-modal-scale" appear>
          <div class="report-box" v-if="modelValue">
            <!-- 关闭按钮 -->
            <button class="report-close" @click="close" aria-label="关闭">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>

            <!-- ===== 提交成功视图 ===== -->
            <div v-if="submitted" class="report-success">
              <div class="report-success-icon">
                <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                  <circle cx="24" cy="24" r="22" stroke="currentColor" stroke-width="2" opacity=".18"/>
                  <path d="M14 24.5l7 7 13-14" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div class="report-success-title">
                {{ submitResult?.duplicated ? '你已提交过该举报' : '举报已提交' }}
              </div>
              <div class="report-success-desc">
                {{ submitResult?.duplicated
                  ? '该内容已有一条待处理的举报记录，平台会尽快处理。'
                  : '感谢你的反馈，平台会尽快审核处理。你可以在个人中心查看举报进度。'
                }}
              </div>
              <button class="report-btn report-btn-primary" @click="close">知道了</button>
            </div>

            <!-- ===== 举报表单视图 ===== -->
            <div v-else>
              <!-- 标题 -->
              <div class="report-header">
                <div class="report-header-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
                    <line x1="4" y1="22" x2="4" y2="15"/>
                  </svg>
                </div>
                <div>
                  <div class="report-title">举报{{ targetTypeLabel }}</div>
                  <div class="report-subtitle" v-if="target?.targetTitle">{{ target.targetTitle }}</div>
                </div>
              </div>

              <!-- 举报原因选择 -->
              <div class="report-section">
                <div class="report-label">请选择举报原因 <span class="report-required">*</span></div>
                <div class="report-reason-grid">
                  <button
                    v-for="option in REASON_OPTIONS"
                    :key="option.label"
                    class="report-reason-chip"
                    :class="{
                      active: option.value === '' ? selectedReason === '__custom__' : selectedReason === option.value
                    }"
                    @click="selectReason(option)"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>

              <!-- 自定义原因输入 -->
              <div v-if="isCustomReason" class="report-section">
                <div class="report-label">请输入具体原因 <span class="report-required">*</span></div>
                <input
                  v-model="customReason"
                  class="report-input"
                  type="text"
                  maxlength="50"
                  placeholder="请简要描述举报原因（2-50字）"
                  @keyup.enter="doSubmit"
                />
              </div>

              <!-- 补充说明 -->
              <div class="report-section">
                <div class="report-label">补充说明 <span class="report-optional">选填</span></div>
                <textarea
                  v-model="detail"
                  class="report-textarea"
                  maxlength="1000"
                  rows="3"
                  placeholder="提供更多细节，帮助平台更快处理..."
                />
                <div class="report-char-count">{{ detail.length }} / 1000</div>
              </div>

              <!-- 底部操作 -->
              <div class="report-footer">
                <div class="report-tip">举报信息仅平台管理员可见，不会公开展示</div>
                <div class="report-actions">
                  <button class="report-btn report-btn-ghost" @click="close">取消</button>
                  <button
                    class="report-btn report-btn-primary"
                    :disabled="!canSubmit"
                    @click="doSubmit"
                  >
                    <span v-if="submitting" class="report-spinner"></span>
                    {{ submitting ? '提交中...' : '提交举报' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </transition>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
/* ── 遮罩层 ────────────────────────────────────────────── */
.report-overlay {
  position: fixed;
  inset: 0;
  z-index: 95;
  background: rgba(0, 0, 0, .56);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

/* ── 弹窗主体 ──────────────────────────────────────────── */
.report-box {
  width: min(100%, 480px);
  background: var(--bg2, #1a1a1a);
  border: .5px solid var(--bd, rgba(255,255,255,.08));
  border-radius: 18px;
  padding: 24px 26px 20px;
  position: relative;
  box-shadow: 0 24px 80px rgba(0, 0, 0, .45);
  max-height: 90vh;
  overflow-y: auto;
}

/* ── 关闭按钮 ──────────────────────────────────────────── */
.report-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--tx3, #888);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all .18s;
}
.report-close:hover {
  background: rgba(255, 255, 255, .06);
  color: var(--tx, #eee);
}

/* ── 标题区 ────────────────────────────────────────────── */
.report-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 22px;
}
.report-header-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, rgba(239, 68, 68, .18), rgba(239, 68, 68, .08));
  color: #ef4444;
  flex-shrink: 0;
}
.report-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--tx, #eee);
  line-height: 1.3;
}
.report-subtitle {
  font-size: 12px;
  color: var(--tx3, #888);
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 340px;
}

/* ── 表单区域 ──────────────────────────────────────────── */
.report-section {
  margin-bottom: 18px;
}
.report-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx2, #bbb);
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.report-required {
  color: #ef4444;
  font-size: 12px;
}
.report-optional {
  font-size: 11px;
  font-weight: 400;
  color: var(--tx3, #888);
  background: rgba(255,255,255,.04);
  padding: 1px 6px;
  border-radius: 4px;
}

/* ── 原因选择网格 ──────────────────────────────────────── */
.report-reason-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.report-reason-chip {
  height: 34px;
  padding: 0 16px;
  border-radius: 17px;
  border: 1px solid var(--bd, rgba(255,255,255,.1));
  background: rgba(255, 255, 255, .03);
  color: var(--tx2, #bbb);
  font-size: 13px;
  cursor: pointer;
  transition: all .2s;
  white-space: nowrap;
}
.report-reason-chip:hover {
  border-color: rgba(239, 68, 68, .3);
  color: var(--tx, #eee);
  background: rgba(239, 68, 68, .06);
}
.report-reason-chip.active {
  border-color: #ef4444;
  color: #ef4444;
  background: rgba(239, 68, 68, .12);
  font-weight: 600;
}

/* ── 输入框 ────────────────────────────────────────────── */
.report-input {
  width: 100%;
  height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--bd, rgba(255,255,255,.1));
  background: rgba(255, 255, 255, .03);
  color: var(--tx, #eee);
  font-size: 13px;
  outline: none;
  transition: border-color .2s;
}
.report-input:focus {
  border-color: rgba(239, 68, 68, .4);
}
.report-input::placeholder {
  color: var(--tx3, #666);
}

/* ── 文本域 ────────────────────────────────────────────── */
.report-textarea {
  width: 100%;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--bd, rgba(255,255,255,.1));
  background: rgba(255, 255, 255, .03);
  color: var(--tx, #eee);
  font-size: 13px;
  outline: none;
  resize: vertical;
  min-height: 72px;
  max-height: 160px;
  transition: border-color .2s;
  font-family: inherit;
  line-height: 1.6;
}
.report-textarea:focus {
  border-color: rgba(239, 68, 68, .4);
}
.report-textarea::placeholder {
  color: var(--tx3, #666);
}
.report-char-count {
  text-align: right;
  font-size: 11px;
  color: var(--tx3, #666);
  margin-top: 4px;
}

/* ── 底部操作区 ────────────────────────────────────────── */
.report-footer {
  margin-top: 6px;
  padding-top: 16px;
  border-top: .5px solid var(--bd, rgba(255,255,255,.06));
}
.report-tip {
  font-size: 11px;
  color: var(--tx3, #777);
  margin-bottom: 14px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.report-tip::before {
  content: '🔒';
  font-size: 12px;
}
.report-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

/* ── 按钮 ──────────────────────────────────────────────── */
.report-btn {
  height: 38px;
  padding: 0 22px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all .2s;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.report-btn-ghost {
  background: rgba(255, 255, 255, .04);
  color: var(--tx2, #bbb);
  border: 1px solid var(--bd, rgba(255,255,255,.1));
}
.report-btn-ghost:hover {
  background: rgba(255, 255, 255, .08);
  color: var(--tx, #eee);
}
.report-btn-primary {
  background: linear-gradient(135deg, #ef4444, #dc2626);
  color: #fff;
  box-shadow: 0 2px 12px rgba(239, 68, 68, .25);
}
.report-btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, #f87171, #ef4444);
  box-shadow: 0 4px 18px rgba(239, 68, 68, .35);
}
.report-btn-primary:disabled {
  opacity: .45;
  cursor: not-allowed;
  box-shadow: none;
}

/* ── 加载动画 ──────────────────────────────────────────── */
.report-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid rgba(255,255,255,.3);
  border-top-color: #fff;
  border-radius: 50%;
  animation: report-spin .6s linear infinite;
}
@keyframes report-spin {
  to { transform: rotate(360deg); }
}

/* ── 成功视图 ──────────────────────────────────────────── */
.report-success {
  text-align: center;
  padding: 20px 0 8px;
}
.report-success-icon {
  color: #22c55e;
  margin-bottom: 16px;
  display: flex;
  justify-content: center;
}
.report-success-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--tx, #eee);
  margin-bottom: 8px;
}
.report-success-desc {
  font-size: 13px;
  color: var(--tx3, #888);
  line-height: 1.6;
  margin-bottom: 24px;
  max-width: 320px;
  margin-left: auto;
  margin-right: auto;
}

/* ── 过渡动画 ──────────────────────────────────────────── */
.report-modal-fade-enter-active,
.report-modal-fade-leave-active {
  transition: opacity .22s ease;
}
.report-modal-fade-enter-from,
.report-modal-fade-leave-to {
  opacity: 0;
}
.report-modal-scale-enter-active {
  transition: all .28s cubic-bezier(.34, 1.56, .64, 1);
}
.report-modal-scale-leave-active {
  transition: all .18s ease;
}
.report-modal-scale-enter-from {
  opacity: 0;
  transform: scale(.92) translateY(10px);
}
.report-modal-scale-leave-to {
  opacity: 0;
  transform: scale(.96);
}

/* ── 亮色主题适配 ──────────────────────────────────────── */
:root[data-theme="light"] .report-box {
  background: #fff;
  border-color: rgba(0,0,0,.08);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .12);
}
:root[data-theme="light"] .report-reason-chip {
  background: rgba(0, 0, 0, .03);
  border-color: rgba(0,0,0,.1);
  color: #555;
}
:root[data-theme="light"] .report-reason-chip:hover {
  background: rgba(239, 68, 68, .05);
  color: #333;
}
:root[data-theme="light"] .report-reason-chip.active {
  background: rgba(239, 68, 68, .08);
}
:root[data-theme="light"] .report-input,
:root[data-theme="light"] .report-textarea {
  background: rgba(0, 0, 0, .02);
  border-color: rgba(0,0,0,.1);
  color: #333;
}
:root[data-theme="light"] .report-input:focus,
:root[data-theme="light"] .report-textarea:focus {
  border-color: rgba(239, 68, 68, .4);
}
:root[data-theme="light"] .report-btn-ghost {
  background: rgba(0, 0, 0, .03);
  border-color: rgba(0,0,0,.1);
  color: #555;
}
:root[data-theme="light"] .report-btn-ghost:hover {
  background: rgba(0, 0, 0, .06);
  color: #333;
}
</style>
