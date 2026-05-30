<!-- 中文：全局 Toast 提示宿主。负责渲染 ui store 中的 toast 状态。 -->
<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
const ui = useUiStore()
</script>

<template>
  <div id="toast" :class="{ sh: ui.toastVisible }" :data-type="ui.toastType">
    {{ ui.toastMessage }}
  </div>
</template>

<style scoped>
#toast[data-type="success"] { border-color: rgba(91,171,110,.55); color: var(--green); }
#toast[data-type="error"] { border-color: rgba(224,85,85,.55); color: var(--red); }
#toast[data-type="warning"] { border-color: rgba(212,132,74,.55); color: var(--al); }
</style>
