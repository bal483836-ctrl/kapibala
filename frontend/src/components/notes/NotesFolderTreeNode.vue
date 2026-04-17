<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Note, NoteFolder } from '@/types'

type TreeCreateDraft = {
  kind: 'folder' | 'note'
  parentId: string | null
  value: string
}

type TreeDragPayload = {
  kind: 'folder' | 'note'
  id: string
  parentId?: string | null
}

type TreeDropPayload = {
  targetType: 'folder' | 'note'
  targetId: string
  targetParentId: string | null
  targetIndex: number
}

const props = withDefaults(defineProps<{
  folder: NoteFolder
  folders: NoteFolder[]
  notes: Note[]
  activeNoteId?: string | null
  selectedFolderId?: string | null
  depth?: number
  pendingCreate?: TreeCreateDraft | null
  draggedItem?: TreeDragPayload | null
  dragOverKey?: string | null
}>(), {
  depth: 0,
  activeNoteId: null,
  selectedFolderId: null,
  pendingCreate: null,
  draggedItem: null,
  dragOverKey: null
})

const emit = defineEmits<{
  (e: 'select-folder', folder: NoteFolder): void
  (e: 'open-note', note: Note): void
  (e: 'context-folder', payload: { event: MouseEvent; folder: NoteFolder }): void
  (e: 'context-note', payload: { event: MouseEvent; note: Note }): void
  (e: 'update-create-value', value: string): void
  (e: 'confirm-create', payload: { kind: 'folder' | 'note'; parentId: string | null }): void
  (e: 'cancel-create'): void
  (e: 'drag-start', payload: TreeDragPayload): void
  (e: 'drag-over', payload: TreeDropPayload): void
  (e: 'drop', payload: TreeDropPayload): void
  (e: 'drag-end'): void
}>()

const children = computed(() => props.folders
  .filter(f => f.parentId === props.folder.id)
  .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)))

const ownNotes = computed(() => props.notes
  .filter(n => n.folderId === props.folder.id)
  .sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || '')))

const expanded = ref(true)
const hasChildren = computed(() => children.value.length > 0 || ownNotes.value.length > 0)
const isCreateTarget = computed(() => props.pendingCreate?.parentId === props.folder.id)
const createInputRef = ref<HTMLInputElement | null>(null)
let blurConfirmTimer: ReturnType<typeof setTimeout> | null = null

const folderDragClass = computed(() => ({
  on: expanded.value,
  dragging: props.draggedItem?.kind === 'folder' && props.draggedItem.id === props.folder.id,
  'drag-over': props.dragOverKey === `folder:${props.folder.id}`
}))

// Auto-expand and focus when this folder becomes create target
watch(isCreateTarget, (val) => {
  if (val) {
    expanded.value = true
    nextTick(() => {
      // Use nextTick twice to ensure DOM is rendered
      nextTick(() => {
        createInputRef.value?.focus()
        createInputRef.value?.select()
      })
    })
  }
})

function toggleExpanded() {
  expanded.value = !expanded.value
}

function openFolderContext(event: MouseEvent) {
  event.preventDefault()
  emit('context-folder', { event, folder: props.folder })
}

function openNoteContext(event: MouseEvent, note: Note) {
  event.preventDefault()
  emit('context-note', { event, note })
}

function handleCreateEnter() {
  if (!props.pendingCreate) return
  // Clear any pending blur timer
  if (blurConfirmTimer) { clearTimeout(blurConfirmTimer); blurConfirmTimer = null }
  emit('confirm-create', { kind: props.pendingCreate.kind, parentId: props.folder.id })
}

function handleCreateBlur() {
  if (!props.pendingCreate) return
  // Delay blur confirm to avoid racing with Enter key
  blurConfirmTimer = setTimeout(() => {
    if (props.pendingCreate?.parentId === props.folder.id) {
      emit('confirm-create', { kind: props.pendingCreate.kind, parentId: props.folder.id })
    }
    blurConfirmTimer = null
  }, 120)
}

function handleFolderDragStart(event: DragEvent) {
  event.dataTransfer?.setData('application/x-kapibala-folder', props.folder.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  emit('drag-start', { kind: 'folder', id: props.folder.id, parentId: props.folder.parentId ?? null })
}

function handleFolderDragOver(event: DragEvent) {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  emit('drag-over', {
    targetType: 'folder',
    targetId: props.folder.id,
    targetParentId: props.folder.id,
    targetIndex: props.draggedItem?.kind === 'folder' ? children.value.length : ownNotes.value.length
  })
}

function handleFolderDrop(event: DragEvent) {
  event.preventDefault()
  emit('drop', {
    targetType: 'folder',
    targetId: props.folder.id,
    targetParentId: props.folder.id,
    targetIndex: props.draggedItem?.kind === 'folder' ? children.value.length : ownNotes.value.length
  })
}

function handleNoteDragStart(event: DragEvent, note: Note) {
  event.stopPropagation()
  event.dataTransfer?.setData('application/x-kapibala-note', note.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  emit('drag-start', { kind: 'note', id: note.id, parentId: note.folderId ?? null })
}

function handleNoteDragOver(event: DragEvent, note: Note, index: number) {
  event.preventDefault()
  event.stopPropagation()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  emit('drag-over', { targetType: 'note', targetId: note.id, targetParentId: props.folder.id, targetIndex: index })
}

function handleNoteDrop(event: DragEvent, note: Note, index: number) {
  event.preventDefault()
  event.stopPropagation()
  emit('drop', { targetType: 'note', targetId: note.id, targetParentId: props.folder.id, targetIndex: index })
}
</script>

<template>
  <!-- 文件夹行 -->
  <div
    class="nf-folder"
    :class="folderDragClass"
    draggable="true"
    @click="toggleExpanded"
    @contextmenu="openFolderContext"
    @dragstart="handleFolderDragStart"
    @dragover="handleFolderDragOver"
    @drop="handleFolderDrop"
    @dragend="emit('drag-end')"
  >
    <span class="nf-arrow" :class="{ open: expanded }">▶</span>
    <span>📁</span>
    <span>{{ folder.name }}</span>
  </div>

  <!-- 子内容（展开时显示） -->
  <div v-if="expanded || isCreateTarget" class="nf-children">
    <!-- 新建行（简约风格） -->
    <div v-if="isCreateTarget && pendingCreate" :class="pendingCreate.kind === 'note' ? 'nf-new-item file' : 'nf-new-item'" @click.stop>
      <span>{{ pendingCreate.kind === 'note' ? '📄' : '📁' }}</span>
      <input
        ref="createInputRef"
        class="nf-new-input"
        :value="pendingCreate.value"
        :placeholder="pendingCreate.kind === 'note' ? '文件名称...' : '文件夹名称...'"
        @input="emit('update-create-value', ($event.target as HTMLInputElement).value)"
        @keydown.enter.prevent="handleCreateEnter"
        @keydown.esc.prevent="emit('cancel-create')"
        @blur="handleCreateBlur"
      />
    </div>

    <!-- 文件行 -->
    <div
      v-for="(note, index) in ownNotes"
      :key="note.id"
      class="nf-file"
      :class="{ on: activeNoteId === note.id, dragging: draggedItem?.kind === 'note' && draggedItem.id === note.id, 'drag-over': dragOverKey === `note:${note.id}` }"
      draggable="true"
      @click="emit('open-note', note)"
      @contextmenu="openNoteContext($event, note)"
      @dragstart="handleNoteDragStart($event, note)"
      @dragover="handleNoteDragOver($event, note, index)"
      @drop="handleNoteDrop($event, note, index)"
      @dragend="emit('drag-end')"
    >
      📄 {{ note.title || '未命名笔记' }}
    </div>

    <!-- 递归子文件夹 -->
    <NotesFolderTreeNode
      v-for="child in children"
      :key="child.id"
      :folder="child"
      :folders="folders"
      :notes="notes"
      :depth="depth + 1"
      :active-note-id="activeNoteId"
      :selected-folder-id="selectedFolderId"
      :pending-create="pendingCreate"
      :dragged-item="draggedItem"
      :drag-over-key="dragOverKey"
      @select-folder="emit('select-folder', $event)"
      @open-note="emit('open-note', $event)"
      @context-folder="emit('context-folder', $event)"
      @context-note="emit('context-note', $event)"
      @update-create-value="emit('update-create-value', $event)"
      @confirm-create="emit('confirm-create', $event)"
      @cancel-create="emit('cancel-create')"
      @drag-start="emit('drag-start', $event)"
      @drag-over="emit('drag-over', $event)"
      @drop="emit('drop', $event)"
      @drag-end="emit('drag-end')"
    />
  </div>
</template>
