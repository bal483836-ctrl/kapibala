<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Note, NoteFolder } from '@/types'

const props = withDefaults(defineProps<{
  folder: NoteFolder
  folders: NoteFolder[]
  notes: Note[]
  activeNoteId?: string | null
  selectedFolderId?: string | null
  depth?: number
}>(), {
  depth: 0,
  activeNoteId: null,
  selectedFolderId: null
})

const emit = defineEmits<{
  (e: 'select-folder', folder: NoteFolder): void
  (e: 'open-note', note: Note): void
  (e: 'rename-folder', folder: NoteFolder): void
  (e: 'create-child', folder: NoteFolder): void
  (e: 'remove-folder', folder: NoteFolder): void
  (e: 'delete-note', note: Note): void
}>()

const children = computed(() => props.folders
  .filter((item) => item.parentId === props.folder.id)
  .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)))

const ownNotes = computed(() => props.notes.filter((item) => item.folderId === props.folder.id))
const indentStyle = computed(() => ({ marginLeft: `${props.depth * 14}px` }))
const expanded = ref(true)
const hasChildren = computed(() => children.value.length > 0 || ownNotes.value.length > 0)

function toggleExpanded() {
  if (!hasChildren.value) return
  expanded.value = !expanded.value
}
</script>

<template>
  <div :style="indentStyle">
    <div class="nf-folder on" :class="{ 'is-selected': selectedFolderId === folder.id }" @click="emit('select-folder', folder)">
      <span class="nf-arrow" :class="{ open: expanded }" :style="{ opacity: hasChildren ? 1 : 0.35 }" @click.stop="toggleExpanded">›</span>
      <span style="flex:1">{{ folder.name }}</span>
      <button class="mc" style="font-size:11px; color:inherit" title="重命名目录" @click.stop="emit('rename-folder', folder)">✎</button>
      <button class="mc" style="font-size:11px; color:inherit" title="新建子目录" @click.stop="emit('create-child', folder)">＋</button>
      <button class="mc" style="font-size:11px; color:inherit" title="删除目录" @click.stop="emit('remove-folder', folder)">×</button>
    </div>

    <template v-if="expanded">
      <div
        v-for="note in ownNotes"
        :key="note.id"
        class="nf-file"
        :class="{ on: activeNoteId === note.id }"
        @click="emit('open-note', note)"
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
        @select-folder="emit('select-folder', $event)"
        @open-note="emit('open-note', $event)"
        @rename-folder="emit('rename-folder', $event)"
        @create-child="emit('create-child', $event)"
        @remove-folder="emit('remove-folder', $event)"
        @delete-note="emit('delete-note', $event)"
      />
    </template>
  </div>
</template>
