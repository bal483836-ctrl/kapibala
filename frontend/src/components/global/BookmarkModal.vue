<!-- 中文：全局收藏弹窗。选择/管理收藏夹并将当前内容加入收藏。 -->
<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { BookmarkApi } from '@/api/endpoints'
import type { BookmarkFolderItem } from '@/api/endpoints'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  visible: boolean
  targetType: string
  targetId: string
  targetTitle?: string
  targetCover?: string
}>()

const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void
  (e: 'done', result: { bookmarked: boolean; folderId: string | null; folderName: string }): void
}>()

const ui = useUiStore()

const folders = ref<BookmarkFolderItem[]>([])
const loading = ref(false)
const selectedFolderId = ref<string | null>(null)
const isBookmarked = ref(false)
const currentFolderId = ref<string | null>(null)
const hasValidTarget = computed(() => Boolean(props.targetType && props.targetId && props.targetId !== 'demo'))

// 新建收藏夹
const showCreateForm = ref(false)
const newFolderName = ref('')
const newFolderDesc = ref('')
const creating = ref(false)

watch(() => props.visible, async (val) => {
  if (val) {
    if (!hasValidTarget.value) {
      ui.toast('内容尚未加载完成，暂时无法收藏', 'warning')
      close()
      return
    }
    await loadData()
  } else {
    showCreateForm.value = false
    newFolderName.value = ''
    newFolderDesc.value = ''
  }
})

async function loadData() {
  if (!hasValidTarget.value) return
  loading.value = true
  try {
    const [folderList, checkResult] = await Promise.all([
      BookmarkApi.folders(),
      BookmarkApi.check(props.targetType, props.targetId),
    ])
    folders.value = folderList
    isBookmarked.value = checkResult.bookmarked
    currentFolderId.value = checkResult.folderId
    selectedFolderId.value = checkResult.folderId
  } catch (err: any) {
    console.error('[BookmarkModal] loadData failed:', err)
  } finally {
    loading.value = false
  }
}

async function createFolder() {
  if (!newFolderName.value.trim()) return
  creating.value = true
  try {
    const folder = await BookmarkApi.createFolder({
      name: newFolderName.value.trim(),
      description: newFolderDesc.value.trim(),
    })
    folders.value.push(folder)
    selectedFolderId.value = folder.id
    showCreateForm.value = false
    newFolderName.value = ''
    newFolderDesc.value = ''
    ui.toast('收藏夹创建成功', 'success')
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '创建失败', 'warning')
  } finally {
    creating.value = false
  }
}

async function confirmBookmark() {
  if (!hasValidTarget.value) {
    ui.toast('内容尚未加载完成，暂时无法收藏', 'warning')
    close()
    return
  }
  loading.value = true
  try {
    const result = await BookmarkApi.add({
      targetType: props.targetType,
      targetId: props.targetId,
      folderId: selectedFolderId.value,
      targetTitle: props.targetTitle,
      targetCover: props.targetCover,
    })
    const folderName = selectedFolderName.value
    isBookmarked.value = true
    ui.toast(`已收藏到「${folderName}」`, 'success')
    emit('done', { bookmarked: true, folderId: result.folderId, folderName })
    close()
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '收藏失败', 'warning')
  } finally {
    loading.value = false
  }
}

async function cancelBookmark() {
  if (!hasValidTarget.value) {
    ui.toast('内容尚未加载完成，暂时无法取消收藏', 'warning')
    close()
    return
  }
  loading.value = true
  try {
    await BookmarkApi.remove(props.targetType, props.targetId)
    isBookmarked.value = false
    ui.toast('已取消收藏', 'info')
    emit('done', { bookmarked: false, folderId: null, folderName: '' })
    close()
  } catch (err: any) {
    ui.toast(err?.response?.data?.message || err?.message || '取消失败', 'warning')
  } finally {
    loading.value = false
  }
}

const selectedFolderName = computed(() => {
  if (!selectedFolderId.value) return '未分类'
  const f = folders.value.find((f) => f.id === selectedFolderId.value)
  return f?.name || '未分类'
})

function close() {
  emit('update:visible', false)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="bm-fade">
      <div v-if="visible" class="bm-overlay" @click.self="close">
        <div class="bm-modal">
          <div class="bm-header">
            <span class="bm-title">{{ isBookmarked ? '编辑收藏' : '收藏到收藏夹' }}</span>
            <button class="bm-close" @click="close">&times;</button>
          </div>

          <div class="bm-body">
            <div v-if="loading && folders.length === 0" class="bm-loading">加载中...</div>

            <template v-else>
              <!-- 收藏夹列表 -->
              <div class="bm-folder-list">
                <label
                  class="bm-folder-item"
                  :class="{ selected: selectedFolderId === null }"
                  @click="selectedFolderId = null"
                >
                  <span class="bm-folder-icon">📋</span>
                  <span class="bm-folder-name">未分类</span>
                  <span class="bm-folder-check" v-if="selectedFolderId === null">✓</span>
                </label>

                <label
                  v-for="folder in folders"
                  :key="folder.id"
                  class="bm-folder-item"
                  :class="{ selected: selectedFolderId === folder.id }"
                  @click="selectedFolderId = folder.id"
                >
                  <span class="bm-folder-icon">{{ folder.icon || '📁' }}</span>
                  <div class="bm-folder-info">
                    <span class="bm-folder-name">{{ folder.name }}</span>
                    <span class="bm-folder-desc" v-if="folder.description">{{ folder.description }}</span>
                  </div>
                  <span class="bm-folder-count">{{ folder.itemCount }}项</span>
                  <span class="bm-folder-check" v-if="selectedFolderId === folder.id">✓</span>
                </label>
              </div>

              <!-- 新建收藏夹 -->
              <div v-if="!showCreateForm" class="bm-create-btn" @click="showCreateForm = true">
                <span>+</span> 新建收藏夹
              </div>
              <div v-else class="bm-create-form">
                <input
                  v-model="newFolderName"
                  class="bm-input"
                  placeholder="收藏夹名称"
                  maxlength="50"
                  @keyup.enter="createFolder"
                />
                <textarea
                  v-model="newFolderDesc"
                  class="bm-textarea"
                  placeholder="收藏夹描述（可选）"
                  maxlength="200"
                  rows="2"
                />
                <div class="bm-create-actions">
                  <button class="bm-btn bm-btn-ghost" @click="showCreateForm = false">取消</button>
                  <button class="bm-btn bm-btn-primary" :disabled="!newFolderName.trim() || creating" @click="createFolder">
                    {{ creating ? '创建中...' : '创建' }}
                  </button>
                </div>
              </div>
            </template>
          </div>

          <div class="bm-footer">
            <button v-if="isBookmarked" class="bm-btn bm-btn-danger" @click="cancelBookmark" :disabled="loading">
              取消收藏
            </button>
            <div class="bm-footer-right">
              <button class="bm-btn bm-btn-ghost" @click="close">取消</button>
              <button class="bm-btn bm-btn-primary" @click="confirmBookmark" :disabled="loading">
                {{ loading ? '保存中...' : '确认收藏' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.bm-overlay {
  position: fixed; inset: 0; z-index: 9999;
  background: rgba(0,0,0,.45);
  display: flex; align-items: center; justify-content: center;
}
.bm-modal {
  background: var(--bg, #fff); border-radius: 12px;
  width: 420px; max-width: 92vw; max-height: 80vh;
  display: flex; flex-direction: column;
  box-shadow: 0 8px 32px rgba(0,0,0,.18);
}
.bm-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 16px 20px 12px; border-bottom: .5px solid var(--bd, #eee);
}
.bm-title { font-size: 16px; font-weight: 600; color: var(--tx, #222); }
.bm-close {
  background: none; border: none; font-size: 22px; cursor: pointer;
  color: var(--tx3, #999); line-height: 1; padding: 0 4px;
}
.bm-close:hover { color: var(--tx, #222); }
.bm-body {
  flex: 1; overflow-y: auto; padding: 12px 20px;
  overscroll-behavior: contain;
}
.bm-loading { text-align: center; padding: 24px 0; color: var(--tx3, #999); font-size: 13px; }
.bm-folder-list { display: flex; flex-direction: column; gap: 4px; }
.bm-folder-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 8px; cursor: pointer;
  transition: background .15s;
}
.bm-folder-item:hover { background: var(--bg2, #f5f5f5); }
.bm-folder-item.selected { background: var(--primary-bg, #fff7ed); }
.bm-folder-icon { font-size: 20px; flex-shrink: 0; }
.bm-folder-info { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.bm-folder-name { font-size: 14px; color: var(--tx, #222); font-weight: 500; }
.bm-folder-desc { font-size: 11px; color: var(--tx3, #999); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bm-folder-count { font-size: 11px; color: var(--tx3, #999); flex-shrink: 0; }
.bm-folder-check { color: var(--primary, #e67e22); font-weight: 700; font-size: 16px; flex-shrink: 0; }
.bm-create-btn {
  display: flex; align-items: center; gap: 6px;
  padding: 10px 12px; margin-top: 8px; border-radius: 8px;
  color: var(--primary, #e67e22); font-size: 14px; cursor: pointer;
  transition: background .15s;
}
.bm-create-btn:hover { background: var(--bg2, #f5f5f5); }
.bm-create-btn span { font-size: 18px; font-weight: 300; }
.bm-create-form {
  margin-top: 8px; padding: 12px; border-radius: 8px;
  background: var(--bg2, #f5f5f5);
}
.bm-input, .bm-textarea {
  width: 100%; border: 1px solid var(--bd, #ddd); border-radius: 6px;
  padding: 8px 10px; font-size: 13px; background: var(--bg, #fff);
  color: var(--tx, #222); outline: none; box-sizing: border-box;
}
.bm-input:focus, .bm-textarea:focus { border-color: var(--primary, #e67e22); }
.bm-textarea { margin-top: 8px; resize: none; font-family: inherit; }
.bm-create-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.bm-footer {
  display: flex; align-items: center; justify-content: space-between;
  padding: 12px 20px 16px; border-top: .5px solid var(--bd, #eee);
}
.bm-footer-right { display: flex; gap: 8px; margin-left: auto; }
.bm-btn {
  padding: 7px 16px; border-radius: 6px; font-size: 13px; font-weight: 500;
  cursor: pointer; border: none; transition: all .15s;
}
.bm-btn:disabled { opacity: .5; cursor: not-allowed; }
.bm-btn-primary { background: var(--primary, #e67e22); color: #fff; }
.bm-btn-primary:hover:not(:disabled) { filter: brightness(1.08); }
.bm-btn-ghost { background: var(--bg2, #f0f0f0); color: var(--tx, #222); }
.bm-btn-ghost:hover:not(:disabled) { background: var(--bg3, #e0e0e0); }
.bm-btn-danger { background: none; color: #e74c3c; padding: 7px 12px; }
.bm-btn-danger:hover:not(:disabled) { background: rgba(231,76,60,.08); }

.bm-fade-enter-active, .bm-fade-leave-active { transition: opacity .2s; }
.bm-fade-enter-from, .bm-fade-leave-to { opacity: 0; }

@media (max-width: 480px) {
  .bm-modal { width: 100%; max-width: 100%; border-radius: 12px 12px 0 0; position: fixed; bottom: 0; }
}
</style>
