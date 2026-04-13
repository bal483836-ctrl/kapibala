<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useUiStore } from '@/stores/ui'
import { PostApi } from '@/api/endpoints'
import type { PublishPayload } from '@/types'

const ui = useUiStore()

const kind = computed(() => ui.publishKind || 'article')
const title = ref('')
const tags = ref('')
const contentMarkdown = ref('')
const cover = ref('')
const payload = ref<Record<string, string>>({})
const loading = ref(false)

watch(() => ui.publishOpen, (v) => {
  if (!v) {
    title.value = ''; tags.value = ''; contentMarkdown.value = ''; cover.value = ''
    payload.value = {}
  }
})

async function submit() {
  loading.value = true
  try {
    const body: PublishPayload = {
      type: kind.value,
      title: title.value,
      contentMarkdown: contentMarkdown.value,
      cover: cover.value,
      tags: tags.value.split(/[,，\s]+/).filter(Boolean),
      payload: payload.value
    }
    await PostApi.create(body as unknown as never)
    ui.toast('发布成功', 'success')
    ui.closePublish()
  } catch {
    ui.toast('发布失败，请检查字段', 'error')
  } finally {
    loading.value = false
  }
}

const kindLabel = computed(() => ({
  article: '发布文章', video: '发布视频', model: '发布模型', dataset: '发布数据集',
  tool: '提交工具', skill: '发布 Skill', mcp: '发布 MCP Server'
}[kind.value]))
</script>

<template>
  <div class="mo" :class="{ open: ui.publishOpen }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">{{ kindLabel }}</div>
      <div class="ms">发布后将展示在广场、首页和作者主页</div>

      <div class="fl">标题</div>
      <input class="fi" v-model="title" placeholder="给你的作品起个名字" />

      <template v-if="kind === 'article' || kind === 'skill'">
        <div class="fl">内容 (Markdown / LaTeX)</div>
        <textarea class="fi" rows="10" v-model="contentMarkdown" placeholder="支持 Markdown 与 $LaTeX$ 公式"></textarea>
      </template>

      <template v-if="kind === 'video'">
        <div class="fl">视频链接 / 上传 URL</div>
        <input class="fi" v-model="payload.videoUrl" placeholder="https://..." />
        <div class="fl">封面图 URL</div>
        <input class="fi" v-model="cover" placeholder="https://..." />
        <div class="fl">简介</div>
        <textarea class="fi" rows="4" v-model="contentMarkdown"></textarea>
      </template>

      <template v-if="kind === 'model'">
        <div class="fl">参数规模</div>
        <input class="fi" v-model="payload.parameters" placeholder="7B / 13B / 70B ..." />
        <div class="fl">许可证</div>
        <input class="fi" v-model="payload.license" placeholder="Apache-2.0 / MIT / ..." />
        <div class="fl">Hugging Face / GitHub 链接</div>
        <input class="fi" v-model="payload.repoUrl" />
        <div class="fl">描述</div>
        <textarea class="fi" rows="5" v-model="contentMarkdown"></textarea>
      </template>

      <template v-if="kind === 'dataset'">
        <div class="fl">大小</div>
        <input class="fi" v-model="payload.size" placeholder="2GB / 500万行 ..." />
        <div class="fl">格式</div>
        <input class="fi" v-model="payload.format" placeholder="parquet / jsonl / csv" />
        <div class="fl">描述</div>
        <textarea class="fi" rows="5" v-model="contentMarkdown"></textarea>
      </template>

      <template v-if="kind === 'tool'">
        <div class="fl">工具网址</div>
        <input class="fi" v-model="payload.url" placeholder="https://..." />
        <div class="fl">一句话介绍</div>
        <input class="fi" v-model="payload.tagline" />
        <div class="fl">详细介绍</div>
        <textarea class="fi" rows="5" v-model="contentMarkdown"></textarea>
      </template>

      <template v-if="kind === 'mcp'">
        <div class="fl">服务 URL</div>
        <input class="fi" v-model="payload.serverUrl" placeholder="https://mcp.example.com" />
        <div class="fl">能力列表（逗号分隔）</div>
        <input class="fi" v-model="payload.capabilities" placeholder="chat, tool-use, filesystem ..." />
        <div class="fl">描述</div>
        <textarea class="fi" rows="5" v-model="contentMarkdown"></textarea>
      </template>

      <div class="fl">标签 (逗号分隔)</div>
      <input class="fi" v-model="tags" placeholder="LLM, RAG, 微调 …" />

      <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:16px">
        <button class="btn btn-g" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p" :disabled="loading || !title" @click="submit">{{ loading ? '发布中…' : '立即发布' }}</button>
      </div>
    </div>
  </div>
</template>
