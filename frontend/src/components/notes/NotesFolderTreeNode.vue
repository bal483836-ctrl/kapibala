<script setup lang="ts">
import { computed, ref } from 'vue'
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
  (e: 'rename-folder', folder: NoteFolder): void
  (e: 'create-child', folder: NoteFolder): void
  (e: 'remove-folder', folder: NoteFolder): void
  (e: 'delete-note', note: Note): void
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
  .filter((item) => item.parentId === props.folder.id)
  .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)))

const ownNotes = computed(() => props.notes
  .filter((item) => item.folderId === props.folder.id)
  .sort((a, b) => ((a.orderIndex || 0) - (b.orderIndex || 0)) || (b.updatedAt || '').localeCompare(a.updatedAt || '')))

const indentStyle = computed(() => ({ marginLeft: `${props.depth * 14}px` }))
const expanded = ref(true)
const hasChildren = computed(() => children.value.length > 0 || ownNotes.value.length > 0)
const isCreateTarget = computed(() => props.pendingCreate?.parentId === props.folder.id)
const createRowClass = computed(() => props.pendingCreate?.kind === 'note' ? 'nf-new-item file' : 'nf-new-item')
const folderDragClass = computed(() => ({
  dragging: props.draggedItem?.kind === 'folder' && props.draggedItem.id === props.folder.id,
  'drag-over': props.dragOverKey === `folder:${props.folder.id}`,
  'is-selected': props.selectedFolderId === props.folder.id
}))

function noteDragClass(note: Note) {
  return {
    on: props.activeNoteId === note.id,
    dragging: props.draggedItem?.kind === 'note' && props.draggedItem.id === note.id,
    'drag-over': props.dragOverKey === `note:${note.id}`
  }
}

function toggleExpanded() {
  if (!hasChildren.value && !isCreateTarget.value) return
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
  emit('confirm-create', {
    kind: props.pendingCreate.kind,
    parentId: props.folder.id
  })
}

function handleFolderDragStart(event: DragEvent) {
  event.dataTransfer?.setData('application/x-kapibala-folder', props.folder.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  emit('drag-start', {
    kind: 'folder',
    id: props.folder.id,
    parentId: props.folder.parentId ?? null
  })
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
  emit('drag-start', {
    kind: 'note',
    id: note.id,
    parentId: note.folderId ?? null
  })
}

function handleNoteDragOver(event: DragEvent, note: Note, index: number) {
  event.preventDefault()
  event.stopPropagation()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  emit('drag-over', {
    targetType: 'note',
    targetId: note.id,
    targetParentId: props.folder.id,
    targetIndex: index
  })
}

function handleNoteDrop(event: DragEvent, note: Note, index: number) {
  event.preventDefault()
  event.stopPropagation()
  emit('drop', {
    targetType: 'note',
    targetId: note.id,
    targetParentId: props.folder.id,
    targetIndex: index
  })
}
</script>

<template>
  <div :style="indentStyle">
    <div
      class="nf-folder on"
      :class="folderDragClass"
      draggable="true"
      @click="emit('select-folder', folder)"
      @contextmenu="openFolderContext"
      @dragstart="handleFolderDragStart"
      @dragover="handleFolderDragOver"
      @drop="handleFolderDrop"
      @dragend="emit('drag-end')"
    >
      <span class="nf-arrow" :class="{ open: expanded }" :style="{ opacity: hasChildren || isCreateTarget ? 1 : 0.35 }" @click.stop="toggleExpanded">›</span>
      <span>📁</span>
      <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">{{ folder.name }}</span>
      <button class="mc" style="font-size:11px; color:inherit" title="重命名目录" @click.stop="emit('rename-folder', folder)">✎</button>
      <button class="mc" style="font-size:11px; color:inherit" title="新建子目录" @click.stop="emit('create-child', folder)">＋</button>
      <button class="mc" style="font-size:11px; color:inherit" title="删除目录" @click.stop="emit('remove-folder', folder)">×</button>
    </div>

    <template v-if="expanded || isCreateTarget">
      <div v-if="isCreateTarget && pendingCreate" :class="createRowClass">
        <span>{{ pendingCreate.kind === 'note' ? '📄' : '📁' }}</span>
        <input
          class="nf-new-input"
          :value="pendingCreate.value"
          :placeholder="pendingCreate.kind === 'note' ? '文件名称...' : '文件夹名称...'"
          autofocus
          @input="emit('update-create-value', ($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="handleCreateEnter"
          @keydown.esc.prevent="emit('cancel-create')"
          @blur="handleCreateEnter"
        />
      </div>

      <div
        v-for="(note, index) in ownNotes"
        :key="note.id"
        class="nf-file"
        :class="noteDragClass(note)"
        draggable="true"
        @click="emit('open-note', note)"
        @contextmenu="openNoteContext($event, note)"
        @dragstart="handleNoteDragStart($event, note)"
        @dragover="handleNoteDragOver($event, note, index)"
        @drop="handleNoteDrop($event, note, index)"
        @dragend="emit('drag-end')"
      >
        <span>📄</span>
        <span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">{{ note.title || '未命名笔记' }}</span>
        <button class="mc" style="font-size:12px; color:inherit" @click.stop="emit('delete-note', note)">×</button>
      </div>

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
        @rename-folder="emit('rename-folder', $event)"
        @create-child="emit('create-child', $event)"
        @remove-folder="emit('remove-folder', $event)"
        @delete-note="emit('delete-note', $event)"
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
    </template>
  </div>
</template>
