<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LearnApi } from '@/api/endpoints'
import type { LearnTrack, LearnNode } from '@/types'
import { useUiStore } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const ui = useUiStore()

const tracks = ref<LearnTrack[]>([])
const activeTrack = ref<LearnTrack | null>(null)
const activeNode = ref<LearnNode | null>(null)
const loading = ref(false)

async function loadTracks() {
  loading.value = true
  try {
    tracks.value = await LearnApi.tracks()
    const wanted = (route.params.trackId as string) || tracks.value[0]?.id
    if (wanted) await selectTrack(wanted)
  } catch {
    tracks.value = fallbackTracks
    await selectTrack(tracks.value[0].id)
  } finally {
    loading.value = false
  }
}

async function selectTrack(id: string) {
  router.replace({ name: 'learn', params: { trackId: id } })
  try {
    activeTrack.value = await LearnApi.track(id)
  } catch {
    activeTrack.value = tracks.value.find((t) => t.id === id) || null
  }
  activeNode.value = activeTrack.value?.nodes?.[0] || null
}

async function completeNode(n: LearnNode) {
  try {
    const r = await LearnApi.completeNode(n.id)
    n.done = true
    if (activeTrack.value) activeTrack.value.progress = r.progress
    ui.toast('已完成！+10 学习积分', 'success')
  } catch {
    n.done = true
    ui.toast('离线标记完成', 'info')
  }
}

onMounted(loadTracks)

const fallbackTracks: LearnTrack[] = [
  {
    id: 't1', title: '大语言模型入门到进阶', progress: 0.3, color: '#d4844a',
    nodes: [
      { id: 'n1', trackId: 't1', title: '什么是 LLM', level: 1, kind: 'concept', done: true, description: '从 Transformer 架构开始理解大语言模型的核心原理。' },
      { id: 'n2', trackId: 't1', title: 'Tokenization 机制', level: 1, kind: 'lesson', description: 'BPE、SentencePiece、Tokenizer 实战。' },
      { id: 'n3', trackId: 't1', title: 'Attention 与位置编码', level: 2, kind: 'lesson', description: 'Self-attention、多头注意力、RoPE。' },
      { id: 'n4', trackId: 't1', title: '微调 LoRA 实战', level: 2, kind: 'project', description: '用 PEFT 微调一个 7B 模型。' }
    ]
  },
  {
    id: 't2', title: 'RAG 系统工程化', progress: 0.1, color: '#3db89a',
    nodes: [
      { id: 'n5', trackId: 't2', title: '向量数据库基础', level: 1, kind: 'concept' },
      { id: 'n6', trackId: 't2', title: '嵌入模型选型', level: 1, kind: 'lesson' },
      { id: 'n7', trackId: 't2', title: '重排序与上下文压缩', level: 2, kind: 'lesson' }
    ]
  }
]

const nodeGraph = computed(() => {
  if (!activeTrack.value) return []
  const grouped: Record<number, LearnNode[]> = {}
  for (const n of activeTrack.value.nodes) {
    grouped[n.level] ??= []
    grouped[n.level].push(n)
  }
  return Object.entries(grouped)
    .sort(([a], [b]) => +a - +b)
    .map(([level, nodes]) => ({ level: +level, nodes }))
})
</script>

<template>
  <div id="page-learn" class="page on" style="flex-direction:row">
    <!-- 左侧：学习路径列表 -->
    <aside style="width:260px; border-right:.5px solid var(--bd); padding:14px; overflow-y:auto; flex-shrink:0">
      <div class="sec-lbl">学习路径</div>
      <div v-for="t in tracks" :key="t.id" class="card"
           style="padding:10px; margin-bottom:10px; cursor:pointer"
           :style="{ borderColor: activeTrack?.id === t.id ? 'var(--amber)' : undefined }"
           @click="selectTrack(t.id)">
        <div class="ptitle" style="margin:0 0 6px; font-size:12.5px">{{ t.title }}</div>
        <div class="prw">
          <div class="prl" style="width:auto">进度</div>
          <div class="prb"><div class="prf" :style="{ width: (t.progress * 100) + '%', background: t.color || 'var(--amber)' }"></div></div>
          <div class="prp">{{ Math.round(t.progress * 100) }}%</div>
        </div>
      </div>
    </aside>

    <!-- 中间：知识树 -->
    <div style="flex:1; overflow-y:auto; padding:18px 20px">
      <template v-if="activeTrack">
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px">
          <h2 style="font-family:var(--fs); font-size:20px; margin:0">{{ activeTrack.title }}</h2>
          <span class="tag t-am" style="margin-left:8px">{{ Math.round(activeTrack.progress * 100) }}%</span>
        </div>
        <div v-if="activeTrack.description" class="pexc" style="margin-bottom:18px">{{ activeTrack.description }}</div>

        <div v-for="g in nodeGraph" :key="g.level" style="margin-bottom:18px">
          <div class="sec-lbl">Level {{ g.level }}</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:10px">
            <div v-for="n in g.nodes" :key="n.id" class="card" style="padding:12px; cursor:pointer"
                 :style="{ borderColor: activeNode?.id === n.id ? 'var(--amber)' : undefined, background: n.done ? 'rgba(91,171,110,.06)' : undefined }"
                 @click="activeNode = n">
              <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px">
                <span style="font-size:15px">{{ n.kind === 'project' ? '🛠' : n.kind === 'quiz' ? '❓' : n.kind === 'lesson' ? '📖' : '🧠' }}</span>
                <div class="ptitle" style="margin:0; font-size:12.5px">{{ n.title }}</div>
                <span v-if="n.done" class="tag t-gn" style="margin-left:auto">已完成</span>
              </div>
              <div class="pexc" style="font-size:11.5px" v-if="n.description">{{ n.description }}</div>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- 右侧：节点详情 -->
    <aside v-if="activeNode" style="width:320px; border-left:.5px solid var(--bd); padding:18px; overflow-y:auto; flex-shrink:0">
      <div class="sec-lbl">{{ activeNode.kind.toUpperCase() }}</div>
      <h3 style="font-family:var(--fs); font-size:16px; margin:0 0 10px">{{ activeNode.title }}</h3>
      <div class="pexc" v-if="activeNode.description">{{ activeNode.description }}</div>

      <div v-if="activeNode.resources?.length" class="sep"></div>
      <div v-if="activeNode.resources?.length" class="sec-lbl">相关资源</div>
      <div v-for="r in activeNode.resources || []" :key="r.url" class="drow">
        <span>{{ r.type === 'video' ? '🎬' : r.type === 'paper' ? '📄' : '🔗' }}</span>
        <div class="dr-t"><a :href="r.url" target="_blank" rel="noopener" style="color:var(--al)">{{ r.title }}</a></div>
      </div>

      <div class="sep"></div>
      <button class="btn btn-p" style="width:100%" v-if="!activeNode.done" @click="completeNode(activeNode)">✓ 标记为完成</button>
      <button class="btn btn-g" style="width:100%" v-else disabled>已完成</button>
    </aside>
  </div>
</template>
