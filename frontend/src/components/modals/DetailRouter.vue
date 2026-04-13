<script setup lang="ts">
import { ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { ModelApi, DatasetApi, SkillApi, McpApi, ToolApi, VideoApi, PostApi } from '@/api/endpoints'
import type { Model, Dataset, SkillCard, McpServer, Tool, Video, Post } from '@/types'

const ui = useUiStore()

const loading = ref(false)
const data = ref<Model | Dataset | SkillCard | McpServer | Tool | Video | Post | null>(null)

watch(() => [ui.detailOpen, ui.detailKind, ui.detailId] as const, async ([open, kind, id]) => {
  if (!open || !kind || !id) { data.value = null; return }
  loading.value = true
  try {
    if (kind === 'model') data.value = await ModelApi.detail(id)
    else if (kind === 'dataset') data.value = await DatasetApi.detail(id)
    else if (kind === 'skill') data.value = await SkillApi.detail(id)
    else if (kind === 'mcp') data.value = await McpApi.detail(id)
    else if (kind === 'tool') data.value = await ToolApi.detail(id)
    else if (kind === 'video') data.value = await VideoApi.detail(id)
    else if (kind === 'post') data.value = await PostApi.detail(id)
  } catch {
    data.value = null
  } finally { loading.value = false }
})

const badge: Record<string, string> = {
  model: '🤖 模型', dataset: '📦 数据集', skill: '✨ Skill', mcp: '🔌 MCP Server',
  svc: '🧰 服务', tool: '🛠 工具', video: '🎬 视频', post: '📝 帖子'
}
</script>

<template>
  <div class="mo" :class="{ open: ui.detailOpen }" @click.self="ui.closeDetail()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closeDetail()">✕</button>
      <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px">
        <span class="tag t-am">{{ badge[ui.detailKind || 'model'] || '资源' }}</span>
        <span v-if="loading" style="color:var(--tx3); font-size:11.5px">加载中…</span>
      </div>

      <template v-if="data">
        <h2 style="font-family:var(--fs); font-size:20px; margin:4px 0 6px">{{ (data as any).displayName || (data as any).name || (data as any).title }}</h2>
        <div class="pexc" v-if="(data as any).description">{{ (data as any).description }}</div>

        <div v-if="(data as any).tags?.length" class="ptags" style="margin-top:10px">
          <span v-for="t in (data as any).tags" :key="t" class="tag">#{{ t }}</span>
        </div>

        <div class="sep"></div>

        <div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px">
          <div class="ms-card" v-if="(data as any).downloads !== undefined"><div class="ms-num">{{ (data as any).downloads }}</div><div class="ms-lbl">下载</div></div>
          <div class="ms-card" v-if="(data as any).likes !== undefined"><div class="ms-num">{{ (data as any).likes }}</div><div class="ms-lbl">点赞</div></div>
          <div class="ms-card" v-if="(data as any).views !== undefined"><div class="ms-num">{{ (data as any).views }}</div><div class="ms-lbl">浏览</div></div>
          <div class="ms-card" v-if="(data as any).size"><div class="ms-num">{{ (data as any).size }}</div><div class="ms-lbl">体积</div></div>
          <div class="ms-card" v-if="(data as any).parameters"><div class="ms-num">{{ (data as any).parameters }}</div><div class="ms-lbl">参数</div></div>
          <div class="ms-card" v-if="(data as any).license"><div class="ms-num" style="font-size:13px">{{ (data as any).license }}</div><div class="ms-lbl">许可证</div></div>
        </div>

        <div style="display:flex; gap:10px; margin-top:16px">
          <a v-if="(data as any).url || (data as any).repoUrl" class="btn btn-p" :href="(data as any).url || (data as any).repoUrl" target="_blank" rel="noopener">🌍 打开</a>
          <button class="btn btn-g">⭐ 收藏</button>
          <button class="btn btn-g">🔗 分享</button>
        </div>
      </template>

      <template v-else-if="!loading">
        <div style="padding:30px; text-align:center; color:var(--tx3)">无法加载资源</div>
      </template>
    </div>
  </div>
</template>
