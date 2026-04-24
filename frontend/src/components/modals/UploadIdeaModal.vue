<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { IdeaApi, NoteApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { renderMarkdown } from '@/utils/markdown'
import type { Note } from '@/types'

const emit = defineEmits<{
  close: []
  created: [id: string, slug: string]
}>()

const auth = useAuthStore()
const ui = useUiStore()

// ── 表单字段 ──────────────────────────────────────────────────────────────────
const name = ref('')
const tagline = ref('')
const description = ref('')
const introMarkdown = ref('')
const category = ref('')
const tagsRaw = ref('')
const sdk = ref('GRADIO')
const embedUrl = ref('')
const repoUrl = ref('')
const icon = ref('💡')
const hardware = ref('')
const license = ref('')

// ── 步骤控制 ──────────────────────────────────────────────────────────────────
const step = ref<'basic' | 'intro' | 'advanced'>('basic')

// ── Markdown 编辑器 ──────────────────────────────────────────────────────────
const introPreview = ref(false)
const introHtml = computed(() => introMarkdown.value ? renderMarkdown(introMarkdown.value) : '')

// ── 笔记选择 ──────────────────────────────────────────────────────────────────
const showNotePicker = ref(false)
const notes = ref<Note[]>([])
const notesLoading = ref(false)
const noteSearch = ref('')
const filteredNotes = computed(() => {
  if (!noteSearch.value.trim()) return notes.value
  const q = noteSearch.value.toLowerCase()
  return notes.value.filter(n =>
    n.title.toLowerCase().includes(q) ||
    (n.contentMarkdown || '').toLowerCase().includes(q)
  )
})

async function openNotePicker() {
  showNotePicker.value = true
  if (notes.value.length) return
  notesLoading.value = true
  try {
    const list = await NoteApi.list()
    notes.value = Array.isArray(list) ? list : []
  } catch {
    ui.toast('笔记加载失败', 'warning')
  } finally {
    notesLoading.value = false
  }
}

function pickNote(note: Note) {
  introMarkdown.value = note.contentMarkdown || ''
  if (!name.value && note.title) name.value = note.title
  showNotePicker.value = false
  ui.toast(`已从笔记「${note.title}」导入内容`, 'success')
}

// ── 图标选择 ──────────────────────────────────────────────────────────────────
const iconOptions = ['💡', '🤖', '🎨', '🎵', '🎬', '📊', '🛠', '📚', '🎮', '💻', '🧠', '🌐', '🧊', '🔬', '🚀', '⚡', '🎯', '🔮', '🌟', '🦾']
const showIconPicker = ref(false)

// ── SDK 选项 ──────────────────────────────────────────────────────────────────
const sdkOptions = ['GRADIO', 'STREAMLIT', 'DOCKER', 'STATIC', 'CUSTOM']
const categoryOptions = ['AI 应用', '图像生成', '自然语言处理', '音频处理', '视频处理', '数据分析', '开发工具', '教育', '游戏', '其他']

// ── 提交 ──────────────────────────────────────────────────────────────────────
const submitting = ref(false)

function normalizeTags(raw: string): string[] {
  return raw.split(/[,，\s]+/).map(t => t.trim()).filter(Boolean)
}

function slugify(s: string): string {
  return s.toLowerCase().trim()
    .replace(/[\u4e00-\u9fa5]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `idea-${Date.now()}`
}

const canSubmit = computed(() => name.value.trim().length >= 2 && description.value.trim().length >= 10)

async function submit() {
  if (!canSubmit.value || submitting.value) return
  if (!auth.isLoggedIn) {
    ui.openLogin()
    return
  }
  submitting.value = true
  try {
    const tags = normalizeTags(tagsRaw.value)
    const introParagraphs = introMarkdown.value.trim()
      ? introMarkdown.value.split('\n\n').map(p => p.trim()).filter(Boolean)
      : []
    const result = await IdeaApi.create({
      name: name.value.trim(),
      slug: slugify(name.value.trim()),
      tagline: tagline.value.trim() || undefined,
      description: description.value.trim(),
      category: category.value || undefined,
      tags,
      sdk: sdk.value,
      embedUrl: embedUrl.value.trim() || undefined,
      repoUrl: repoUrl.value.trim() || undefined,
      icon: icon.value,
      hardware: hardware.value.trim() || undefined,
      license: license.value.trim() || undefined,
      introHeading: introMarkdown.value.trim() ? `关于 ${name.value.trim()}` : undefined,
      introParagraphs: introParagraphs.length ? introParagraphs : undefined,
    })
    ui.toast('Idea 已提交，等待审核后将在社区展示 🎉', 'success')
    emit('created', result.id, result.slug)
    emit('close')
  } catch (error: any) {
    ui.toast(error?.message || '提交失败，请稍后重试', 'warning')
  } finally {
    submitting.value = false
  }
}

function close() {
  emit('close')
}

// ── 步骤验证 ──────────────────────────────────────────────────────────────────
function goStep(s: 'basic' | 'intro' | 'advanced') {
  if (s !== 'basic' && !name.value.trim()) {
    ui.toast('请先填写 Idea 名称', 'warning')
    return
  }
  step.value = s
}
</script>

<template>
  <teleport to="body">
    <div class="uim-overlay" @click.self="close">
      <div class="uim-modal">
        <!-- 头部 -->
        <div class="uim-header">
          <div class="uim-header-left">
            <span class="uim-icon">{{ icon }}</span>
            <div>
              <div class="uim-title">发布 Idea</div>
              <div class="uim-sub">分享你的 AI 项目与创意</div>
            </div>
          </div>
          <button class="uim-close" @click="close">✕</button>
        </div>

        <!-- 步骤导航 -->
        <div class="uim-steps">
          <button class="uim-step" :class="{ on: step === 'basic' }" @click="goStep('basic')">
            <span class="uim-step-num">1</span> 基本信息
          </button>
          <span class="uim-step-arrow">›</span>
          <button class="uim-step" :class="{ on: step === 'intro' }" @click="goStep('intro')">
            <span class="uim-step-num">2</span> 介绍内容
          </button>
          <span class="uim-step-arrow">›</span>
          <button class="uim-step" :class="{ on: step === 'advanced' }" @click="goStep('advanced')">
            <span class="uim-step-num">3</span> 高级配置
          </button>
        </div>

        <!-- 内容区 -->
        <div class="uim-body">

          <!-- ── 步骤 1：基本信息 ── -->
          <div v-show="step === 'basic'" class="uim-section">
            <div class="uim-field">
              <label class="uim-label">图标</label>
              <div class="uim-icon-row">
                <button class="uim-icon-btn" @click="showIconPicker = !showIconPicker">{{ icon }} <span class="uim-icon-btn-hint">点击更换</span></button>
                <div v-if="showIconPicker" class="uim-icon-picker">
                  <span v-for="ic in iconOptions" :key="ic" class="uim-icon-opt" :class="{ on: icon === ic }" @click="icon = ic; showIconPicker = false">{{ ic }}</span>
                </div>
              </div>
            </div>

            <div class="uim-field">
              <label class="uim-label">名称 <span class="uim-required">*</span></label>
              <input class="uim-input" v-model="name" placeholder="例如：AI 图像生成器" maxlength="60" />
              <div class="uim-hint">{{ name.length }}/60</div>
            </div>

            <div class="uim-field">
              <label class="uim-label">一句话介绍</label>
              <input class="uim-input" v-model="tagline" placeholder="用一句话描述你的 Idea..." maxlength="120" />
            </div>

            <div class="uim-field">
              <label class="uim-label">详细描述 <span class="uim-required">*</span></label>
              <textarea class="uim-textarea" v-model="description" placeholder="详细描述你的 Idea 是什么、能做什么..." rows="4" maxlength="2000"></textarea>
              <div class="uim-hint">{{ description.length }}/2000</div>
            </div>

            <div class="uim-field-row">
              <div class="uim-field">
                <label class="uim-label">分类</label>
                <select class="uim-select" v-model="category">
                  <option value="">请选择分类</option>
                  <option v-for="cat in categoryOptions" :key="cat" :value="cat">{{ cat }}</option>
                </select>
              </div>
              <div class="uim-field">
                <label class="uim-label">SDK / 框架</label>
                <select class="uim-select" v-model="sdk">
                  <option v-for="s in sdkOptions" :key="s" :value="s">{{ s }}</option>
                </select>
              </div>
            </div>

            <div class="uim-field">
              <label class="uim-label">标签</label>
              <input class="uim-input" v-model="tagsRaw" placeholder="用逗号或空格分隔，例如：stable-diffusion, text-to-image" />
              <div class="uim-hint">多个标签用逗号或空格分隔</div>
            </div>
          </div>

          <!-- ── 步骤 2：介绍内容（Markdown） ── -->
          <div v-show="step === 'intro'" class="uim-section">
            <div class="uim-intro-toolbar">
              <div class="uim-intro-toolbar-left">
                <span class="uim-intro-label">📝 Markdown 介绍</span>
                <span class="uim-intro-hint">支持 Markdown 语法，包括标题、列表、代码块等</span>
              </div>
              <div class="uim-intro-toolbar-right">
                <button class="uim-note-btn" @click="openNotePicker">
                  📒 从笔记导入
                </button>
                <div class="uim-preview-toggle">
                  <button :class="{ on: !introPreview }" @click="introPreview = false">编辑</button>
                  <button :class="{ on: introPreview }" @click="introPreview = true">预览</button>
                </div>
              </div>
            </div>

            <!-- 编辑模式 -->
            <div v-if="!introPreview" class="uim-md-editor-wrap">
              <div class="uim-md-toolbar">
                <button class="uim-md-tool" title="标题" @click="introMarkdown += '\n## 标题\n'">H</button>
                <button class="uim-md-tool" title="粗体" @click="introMarkdown += '**粗体**'"><b>B</b></button>
                <button class="uim-md-tool" title="斜体" @click="introMarkdown += '*斜体*'"><i>I</i></button>
                <button class="uim-md-tool" title="代码" @click="introMarkdown += '\n```\n代码\n```\n'">{ }</button>
                <button class="uim-md-tool" title="列表" @click="introMarkdown += '\n- 列表项\n'">≡</button>
                <button class="uim-md-tool" title="链接" @click="introMarkdown += '[链接文字](https://)'">🔗</button>
                <span class="uim-md-tool-sep"></span>
                <span class="uim-md-chars">{{ introMarkdown.length }} 字符</span>
              </div>
              <textarea
                class="uim-md-textarea"
                v-model="introMarkdown"
                placeholder="# 项目介绍&#10;&#10;在这里用 Markdown 详细介绍你的 Idea...&#10;&#10;## 功能特性&#10;&#10;- 功能一&#10;- 功能二&#10;&#10;## 使用方法&#10;&#10;```python&#10;# 示例代码&#10;```"
                rows="16"
                spellcheck="false"
              ></textarea>
            </div>

            <!-- 预览模式 -->
            <div v-else class="uim-md-preview">
              <div v-if="introMarkdown.trim()" class="idea-markdown rendered-md" v-html="introHtml"></div>
              <div v-else class="uim-md-empty">暂无内容，请切换到编辑模式输入 Markdown</div>
            </div>

            <!-- 笔记选择器 -->
            <div v-if="showNotePicker" class="uim-note-picker">
              <div class="uim-note-picker-header">
                <span>选择笔记</span>
                <button class="uim-close-sm" @click="showNotePicker = false">✕</button>
              </div>
              <div class="uim-note-search">
                <input v-model="noteSearch" placeholder="搜索笔记标题或内容..." class="uim-input" />
              </div>
              <div class="uim-note-list">
                <div v-if="notesLoading" class="uim-note-loading">加载笔记中...</div>
                <div v-else-if="!filteredNotes.length" class="uim-note-empty">
                  {{ notes.length ? '没有匹配的笔记' : '暂无笔记，请先在笔记页面创建' }}
                </div>
                <div
                  v-for="note in filteredNotes"
                  :key="note.id"
                  class="uim-note-item"
                  @click="pickNote(note)"
                >
                  <div class="uim-note-item-title">{{ note.title || '无标题' }}</div>
                  <div class="uim-note-item-meta">
                    <span>{{ note.contentMarkdown?.length || 0 }} 字符</span>
                    <span>{{ new Date(note.updatedAt).toLocaleDateString('zh-CN') }}</span>
                  </div>
                  <div class="uim-note-item-preview">{{ (note.contentMarkdown || '').slice(0, 80) }}...</div>
                </div>
              </div>
            </div>
          </div>

          <!-- ── 步骤 3：高级配置 ── -->
          <div v-show="step === 'advanced'" class="uim-section">
            <div class="uim-field">
              <label class="uim-label">在线体验地址 (embed URL)</label>
              <input class="uim-input" v-model="embedUrl" placeholder="https://huggingface.co/spaces/..." />
              <div class="uim-hint">填写后用户可在 App 标签页直接体验</div>
            </div>

            <div class="uim-field">
              <label class="uim-label">代码仓库地址</label>
              <input class="uim-input" v-model="repoUrl" placeholder="https://github.com/..." />
            </div>

            <div class="uim-field-row">
              <div class="uim-field">
                <label class="uim-label">硬件需求</label>
                <input class="uim-input" v-model="hardware" placeholder="例如：T4 GPU, A10G, CPU Basic" />
              </div>
              <div class="uim-field">
                <label class="uim-label">许可证</label>
                <input class="uim-input" v-model="license" placeholder="例如：MIT, Apache-2.0" />
              </div>
            </div>

            <div class="uim-info-box">
              <div class="uim-info-icon">ℹ️</div>
              <div class="uim-info-text">
                提交后 Idea 将进入审核队列，审核通过后将在社区公开展示。审核通常在 24 小时内完成。
              </div>
            </div>
          </div>
        </div>

        <!-- 底部操作 -->
        <div class="uim-footer">
          <div class="uim-footer-left">
            <button v-if="step !== 'basic'" class="btn btn-g btn-sm" @click="goStep(step === 'advanced' ? 'intro' : 'basic')">← 上一步</button>
          </div>
          <div class="uim-footer-right">
            <button class="btn btn-g btn-sm" @click="close">取消</button>
            <button
              v-if="step !== 'advanced'"
              class="btn btn-p btn-sm"
              @click="goStep(step === 'basic' ? 'intro' : 'advanced')"
              :disabled="!name.trim()"
            >
              下一步 →
            </button>
            <button
              v-else
              class="btn btn-p btn-sm"
              :disabled="!canSubmit || submitting"
              @click="submit"
            >
              {{ submitting ? '提交中...' : '🚀 发布 Idea' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
/* ── 遮罩 & 弹窗容器 ── */
.uim-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(4px);
  z-index: 9000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.uim-modal {
  background: var(--nav-bg, #1a1a2e);
  border: 0.5px solid var(--bd, rgba(255,255,255,.1));
  border-radius: 16px;
  width: 100%;
  max-width: 680px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
}

/* ── 头部 ── */
.uim-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 14px;
  border-bottom: 0.5px solid var(--bd);
  flex-shrink: 0;
}

.uim-header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.uim-icon {
  font-size: 32px;
  line-height: 1;
}

.uim-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--tx);
}

.uim-sub {
  font-size: 11px;
  color: var(--tx3);
  margin-top: 2px;
}

.uim-close {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: none;
  background: var(--s2);
  color: var(--tx3);
  cursor: pointer;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}

.uim-close:hover {
  background: var(--s3);
  color: var(--tx);
}

/* ── 步骤导航 ── */
.uim-steps {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 20px;
  border-bottom: 0.5px solid var(--bd);
  flex-shrink: 0;
  background: var(--s1);
}

.uim-step {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 7px;
  border: none;
  background: none;
  color: var(--tx3);
  font-size: 12px;
  font-family: var(--fn);
  cursor: pointer;
  transition: all 0.15s;
}

.uim-step.on {
  background: var(--ad, rgba(245,158,11,.15));
  color: var(--amber, #f59e0b);
}

.uim-step:hover:not(.on) {
  color: var(--tx2);
  background: var(--s2);
}

.uim-step-num {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--s3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  flex-shrink: 0;
}

.uim-step.on .uim-step-num {
  background: var(--amber, #f59e0b);
  color: #000;
}

.uim-step-arrow {
  color: var(--tx3);
  font-size: 14px;
  opacity: 0.4;
}

/* ── 内容区 ── */
.uim-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
}

.uim-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ── 字段 ── */
.uim-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
}

.uim-field-row {
  display: flex;
  gap: 12px;
}

.uim-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx2);
}

.uim-required {
  color: #ef4444;
}

.uim-input {
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--tx);
  font-family: var(--fn);
  outline: none;
  transition: border-color 0.15s;
  width: 100%;
  box-sizing: border-box;
}

.uim-input:focus {
  border-color: var(--amber, #f59e0b);
}

.uim-textarea {
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 13px;
  color: var(--tx);
  font-family: var(--fn);
  outline: none;
  resize: vertical;
  min-height: 90px;
  transition: border-color 0.15s;
  width: 100%;
  box-sizing: border-box;
  line-height: 1.6;
}

.uim-textarea:focus {
  border-color: var(--amber, #f59e0b);
}

.uim-select {
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--tx);
  font-family: var(--fn);
  outline: none;
  width: 100%;
  cursor: pointer;
  transition: border-color 0.15s;
}

.uim-select:focus {
  border-color: var(--amber, #f59e0b);
}

.uim-hint {
  font-size: 10.5px;
  color: var(--tx3);
}

/* ── 图标选择 ── */
.uim-icon-row {
  position: relative;
}

.uim-icon-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 8px;
  cursor: pointer;
  font-size: 22px;
  transition: all 0.15s;
}

.uim-icon-btn:hover {
  border-color: var(--amber, #f59e0b);
}

.uim-icon-btn-hint {
  font-size: 11px;
  color: var(--tx3);
}

.uim-icon-picker {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  background: var(--nav-bg);
  border: 0.5px solid var(--bd);
  border-radius: 10px;
  padding: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  width: 260px;
  z-index: 100;
  box-shadow: 0 8px 24px rgba(0,0,0,.3);
}

.uim-icon-opt {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  border-radius: 7px;
  cursor: pointer;
  transition: background 0.12s;
}

.uim-icon-opt:hover,
.uim-icon-opt.on {
  background: var(--ad, rgba(245,158,11,.15));
}

/* ── Markdown 编辑器 ── */
.uim-intro-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.uim-intro-toolbar-left {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.uim-intro-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--tx2);
}

.uim-intro-hint {
  font-size: 10.5px;
  color: var(--tx3);
}

.uim-intro-toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.uim-note-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  background: var(--s2);
  border: 0.5px solid var(--bd2);
  border-radius: 7px;
  font-size: 11.5px;
  color: var(--tx2);
  cursor: pointer;
  font-family: var(--fn);
  transition: all 0.15s;
  white-space: nowrap;
}

.uim-note-btn:hover {
  border-color: var(--amber, #f59e0b);
  color: var(--amber, #f59e0b);
}

.uim-preview-toggle {
  display: flex;
  border: 0.5px solid var(--bd2);
  border-radius: 7px;
  overflow: hidden;
}

.uim-preview-toggle button {
  padding: 5px 12px;
  border: none;
  background: none;
  font-size: 11.5px;
  color: var(--tx3);
  cursor: pointer;
  font-family: var(--fn);
  transition: all 0.15s;
}

.uim-preview-toggle button.on {
  background: var(--ad, rgba(245,158,11,.15));
  color: var(--amber, #f59e0b);
}

.uim-md-editor-wrap {
  border: 0.5px solid var(--bd2);
  border-radius: 10px;
  overflow: hidden;
}

.uim-md-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 10px;
  background: var(--s2);
  border-bottom: 0.5px solid var(--bd);
}

.uim-md-tool {
  width: 28px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: none;
  border-radius: 5px;
  font-size: 12px;
  color: var(--tx2);
  cursor: pointer;
  font-family: var(--fn);
  transition: all 0.12s;
}

.uim-md-tool:hover {
  background: var(--s3);
  color: var(--tx);
}

.uim-md-tool-sep {
  flex: 1;
}

.uim-md-chars {
  font-size: 10px;
  color: var(--tx3);
}

.uim-md-textarea {
  width: 100%;
  min-height: 280px;
  background: var(--s1);
  border: none;
  padding: 12px 14px;
  font-size: 13px;
  color: var(--tx);
  font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace;
  outline: none;
  resize: vertical;
  line-height: 1.7;
  box-sizing: border-box;
  display: block;
}

.uim-md-preview {
  min-height: 280px;
  border: 0.5px solid var(--bd2);
  border-radius: 10px;
  padding: 16px;
  background: var(--s1);
}

.uim-md-empty {
  color: var(--tx3);
  font-size: 13px;
  text-align: center;
  padding: 40px 0;
}

/* ── 笔记选择器 ── */
.uim-note-picker {
  border: 0.5px solid var(--bd);
  border-radius: 12px;
  overflow: hidden;
  background: var(--s1);
}

.uim-note-picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: var(--s2);
  border-bottom: 0.5px solid var(--bd);
  font-size: 12px;
  font-weight: 600;
  color: var(--tx);
}

.uim-close-sm {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: none;
  background: var(--s3);
  color: var(--tx3);
  cursor: pointer;
  font-size: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.uim-note-search {
  padding: 8px 12px;
  border-bottom: 0.5px solid var(--bd);
}

.uim-note-list {
  max-height: 240px;
  overflow-y: auto;
}

.uim-note-loading,
.uim-note-empty {
  text-align: center;
  padding: 24px;
  color: var(--tx3);
  font-size: 12px;
}

.uim-note-item {
  padding: 10px 14px;
  border-bottom: 0.5px solid var(--bd);
  cursor: pointer;
  transition: background 0.12s;
}

.uim-note-item:last-child {
  border-bottom: none;
}

.uim-note-item:hover {
  background: var(--s2);
}

.uim-note-item-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tx);
  margin-bottom: 3px;
}

.uim-note-item-meta {
  display: flex;
  gap: 10px;
  font-size: 10.5px;
  color: var(--tx3);
  margin-bottom: 4px;
}

.uim-note-item-preview {
  font-size: 11.5px;
  color: var(--tx3);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ── 高级配置 ── */
.uim-info-box {
  display: flex;
  gap: 10px;
  padding: 12px 14px;
  background: rgba(245, 158, 11, 0.08);
  border: 0.5px solid rgba(245, 158, 11, 0.2);
  border-radius: 10px;
}

.uim-info-icon {
  font-size: 16px;
  flex-shrink: 0;
  line-height: 1.5;
}

.uim-info-text {
  font-size: 12px;
  color: var(--tx2);
  line-height: 1.6;
}

/* ── 底部 ── */
.uim-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-top: 0.5px solid var(--bd);
  flex-shrink: 0;
  background: var(--s1);
}

.uim-footer-right {
  display: flex;
  gap: 8px;
}

/* ── Markdown 渲染样式 ── */
.rendered-md :deep(h1),
.rendered-md :deep(h2),
.rendered-md :deep(h3) {
  color: var(--tx);
  margin: 16px 0 8px;
  font-weight: 600;
}

.rendered-md :deep(h1) { font-size: 18px; }
.rendered-md :deep(h2) { font-size: 15px; }
.rendered-md :deep(h3) { font-size: 13px; }

.rendered-md :deep(p) {
  font-size: 13px;
  color: var(--tx2);
  line-height: 1.8;
  margin-bottom: 10px;
}

.rendered-md :deep(ul),
.rendered-md :deep(ol) {
  padding-left: 20px;
  margin-bottom: 10px;
}

.rendered-md :deep(li) {
  font-size: 13px;
  color: var(--tx2);
  line-height: 1.7;
}

.rendered-md :deep(code) {
  background: var(--s3);
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 12px;
  font-family: monospace;
}

.rendered-md :deep(pre) {
  background: var(--s3);
  border-radius: 8px;
  padding: 12px;
  overflow-x: auto;
  margin-bottom: 12px;
}

.rendered-md :deep(blockquote) {
  border-left: 3px solid var(--amber, #f59e0b);
  padding-left: 12px;
  color: var(--tx3);
  margin: 10px 0;
}

/* ── 响应式 ── */
@media (max-width: 640px) {
  .uim-modal {
    max-height: 95vh;
    border-radius: 12px;
  }

  .uim-field-row {
    flex-direction: column;
  }

  .uim-steps {
    gap: 2px;
  }

  .uim-step {
    font-size: 11px;
    padding: 4px 8px;
  }
}
</style>
