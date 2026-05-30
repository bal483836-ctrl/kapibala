<!-- 中文：笔记文件夹树节点。递归渲染文件夹与笔记，支持拖拽、重命名等操作。 -->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Note, NoteFolder } from '@/types'

type TreeCreateDraft = {
  kind: 'folder' | 'note'
  parentId: string | null
  value: string
  noteType?: 'markdown' | 'latex'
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
  allFolders: NoteFolder[]
  allNotes: Note[]
  folderChildrenMap?: Map<string, NoteFolder[]>
  folderNotesMap?: Map<string, Note[]>
  activeNoteId?: string | null
  depth?: number
  pendingCreate?: TreeCreateDraft | null
  dragOverKey?: string | null
}>(), {
  depth: 0,
  activeNoteId: null,
  pendingCreate: null,
  dragOverKey: null
})

const emit = defineEmits<{
  (e: 'select-note', note: Note): void
  (e: 'folder-context', payload: { event: MouseEvent; folder: NoteFolder }): void
  (e: 'note-context', payload: { event: MouseEvent; note: Note }): void
  (e: 'create-input', value: string): void
  (e: 'create-confirm', payload: { kind: 'folder' | 'note'; parentId: string | null }): void
  (e: 'create-cancel'): void
  (e: 'drag-start', payload: TreeDragPayload): void
  (e: 'drag-over', payload: TreeDropPayload): void
  (e: 'drop', payload: TreeDropPayload): void
}>()

function getNoteType(note: Note): 'markdown' | 'latex' {
  return (note.tags || []).includes('__type:latex') ? 'latex' : 'markdown'
}

// Use pre-grouped maps if available (O(1) lookup), fallback to filter (O(n))
const children = computed(() => {
  if (props.folderChildrenMap) {
    return props.folderChildrenMap.get(props.folder.id) || []
  }
  return props.allFolders
    .filter(f => f.parentId === props.folder.id)
    .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
})

const ownNotes = computed(() => {
  if (props.folderNotesMap) {
    return props.folderNotesMap.get(props.folder.id) || []
  }
  return props.allNotes
    .filter(n => n.folderId === props.folder.id)
    .sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || ''))
})

const expanded = ref(true)
const isCreateTarget = computed(() => props.pendingCreate?.parentId === props.folder.id)
const createInputRef = ref<HTMLInputElement | null>(null)
let blurConfirmTimer: ReturnType<typeof setTimeout> | null = null

const folderDragClass = computed(() => ({
  on: expanded.value,
  'drag-over': props.dragOverKey === `folder:${props.folder.id}`
}))

// Auto-expand and focus when this folder becomes create target
watch(isCreateTarget, (val) => {
  if (val) {
    expanded.value = true
    nextTick(() => {
      nextTick(() => {
        createInputRef.value?.focus()
        createInputRef.value?.select()
      })
    })
  }
})

function toggleExpanded() { expanded.value = !expanded.value }

function openFolderContext(event: MouseEvent) {
  event.preventDefault()
  emit('folder-context', { event, folder: props.folder })
}

function openNoteContext(event: MouseEvent, note: Note) {
  event.preventDefault()
  emit('note-context', { event, note })
}

function handleCreateEnter() {
  if (!props.pendingCreate) return
  if (blurConfirmTimer) { clearTimeout(blurConfirmTimer); blurConfirmTimer = null }
  emit('create-confirm', { kind: props.pendingCreate.kind, parentId: props.folder.id })
}

function handleCreateBlur() {
  if (!props.pendingCreate) return
  blurConfirmTimer = setTimeout(() => {
    if (props.pendingCreate?.parentId === props.folder.id) {
      emit('create-cancel')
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
    targetType: 'folder', targetId: props.folder.id,
    targetParentId: props.folder.id, targetIndex: children.value.length
  })
}

function handleFolderDrop(event: DragEvent) {
  event.preventDefault()
  emit('drop', {
    targetType: 'folder', targetId: props.folder.id,
    targetParentId: props.folder.id, targetIndex: children.value.length
  })
}

function handleNoteDragStart(event: DragEvent, note: Note) {
  event.stopPropagation()
  event.dataTransfer?.setData('application/x-kapibala-note', note.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  emit('drag-start', { kind: 'note', id: note.id, parentId: note.folderId ?? null })
}

function handleNoteDragOver(event: DragEvent, note: Note, index: number) {
  event.preventDefault(); event.stopPropagation()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  emit('drag-over', { targetType: 'note', targetId: note.id, targetParentId: props.folder.id, targetIndex: index })
}

function handleNoteDrop(event: DragEvent, note: Note, index: number) {
  event.preventDefault(); event.stopPropagation()
  emit('drop', { targetType: 'note', targetId: note.id, targetParentId: props.folder.id, targetIndex: index })
}
</script>

<template>
  <!-- 文件夹行 -->
  <div class="nf-folder" :class="folderDragClass"
       draggable="true"
       @click="toggleExpanded"
       @contextmenu="openFolderContext"
       @dragstart="handleFolderDragStart"
       @dragover="handleFolderDragOver"
       @drop="handleFolderDrop">
    <span class="nf-arrow" :class="{ open: expanded }">▶</span>
    <span style="font-size:12px;">📁</span>
    <span>{{ folder.name }}</span>
  </div>

  <!-- 子内容 -->
  <div v-if="expanded || isCreateTarget" class="nf-children">
    <!-- 新建行 -->
    <div v-if="isCreateTarget && pendingCreate"
         :class="pendingCreate.kind === 'note' ? 'nf-new-item file' : 'nf-new-item'" @click.stop>
      <span style="font-size:12px;">{{ pendingCreate.kind === 'folder' ? '📁' : (pendingCreate.noteType === 'latex' ? '📐' : '📄') }}</span>
      <input ref="createInputRef" class="nf-new-input"
             :value="pendingCreate.value"
             :placeholder="pendingCreate.kind === 'note' ? '文件名...' : '文件夹名称...'"
             @input="emit('create-input', ($event.target as HTMLInputElement).value)"
             @keydown.enter.prevent="handleCreateEnter"
             @keydown.esc.prevent="emit('create-cancel')"
             @blur="handleCreateBlur" />
    </div>

    <!-- 文件行 -->
    <div v-for="(note, index) in ownNotes" :key="note.id"
         class="nf-file" :class="{ on: activeNoteId === note.id, 'drag-over': dragOverKey === `note:${note.id}` }"
         draggable="true"
         @click="emit('select-note', note)"
         @contextmenu="openNoteContext($event, note)"
         @dragstart="handleNoteDragStart($event, note)"
         @dragover="handleNoteDragOver($event, note, index)"
         @drop="handleNoteDrop($event, note, index)">
      <span style="font-size:12px;">{{ getNoteType(note) === 'latex' ? '📐' : '📄' }}</span>
      <span>{{ note.title || '未命名笔记' }}</span>
    </div>

    <!-- 递归子文件夹 -->
    <NotesFolderTreeNode
      v-for="child in children" :key="child.id"
      :folder="child" :all-folders="allFolders" :all-notes="allNotes"
      :folder-children-map="folderChildrenMap" :folder-notes-map="folderNotesMap"
      :depth="depth + 1" :active-note-id="activeNoteId"
      :pending-create="pendingCreate" :drag-over-key="dragOverKey"
      @select-note="emit('select-note', $event)"
      @folder-context="emit('folder-context', $event)"
      @note-context="emit('note-context', $event)"
      @create-input="emit('create-input', $event)"
      @create-confirm="emit('create-confirm', $event)"
      @create-cancel="emit('create-cancel')"
      @drag-start="emit('drag-start', $event)"
      @drag-over="emit('drag-over', $event)"
      @drop="emit('drop', $event)"
    />
  </div>
</template>
