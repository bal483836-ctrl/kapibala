<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { VideoApi } from '@/api/endpoints'
import type { Video } from '@/types'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const videos = ref<Video[]>([])
const kw = ref('')
const loading = ref(false)

async function load() {
  loading.value = true
  try { videos.value = (await VideoApi.list({ q: kw.value })).items }
  finally { loading.value = false }
}
onMounted(load)

function dur(sec: number) {
  const m = Math.floor(sec / 60), s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

const featured = computed(() => videos.value[0])
const rest = computed(() => videos.value.slice(1))
</script>

<template>
  <div id="page-video" class="page on" style="flex-direction:column; overflow:hidden">
    <!-- 顶部搜索 & 分类 -->
    <div style="padding:12px 18px; border-bottom:.5px solid var(--bd); display:flex; gap:10px; align-items:center; flex-shrink:0">
      <div class="sec-lbl" style="margin:0">视频专区 · Videos</div>
      <div class="mini-srch" style="margin-left:auto; min-width:260px">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
        <input v-model="kw" placeholder="搜索视频" @keydown.enter="load" />
      </div>
    </div>

    <div style="flex:1; overflow-y:auto; padding:18px">
      <!-- 特色 -->
      <section v-if="featured" class="card" style="padding:0; overflow:hidden; margin-bottom:18px">
        <div style="display:flex; gap:0; min-height:260px">
          <div style="flex:1.4; background:#000; position:relative; display:flex; align-items:center; justify-content:center">
            <img v-if="featured.cover" :src="featured.cover" alt="cover" style="width:100%; height:100%; object-fit:cover; opacity:.92" />
            <div v-else style="color:var(--tx3)">（无封面）</div>
            <div style="position:absolute; bottom:12px; right:12px; background:rgba(0,0,0,.7); padding:2px 8px; border-radius:4px; font-size:11px">{{ dur(featured.duration) }}</div>
          </div>
          <div style="flex:1; padding:18px 20px; display:flex; flex-direction:column; gap:10px">
            <span class="tag t-am">置顶推荐</span>
            <div class="ptitle" style="font-size:18px">{{ featured.title }}</div>
            <div class="pexc">{{ featured.description }}</div>
            <div class="pmeta">
              <div class="ava a28" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ (featured.author as any).nickname?.[0] || 'U' }}</div>
              <span style="font-size:12px; color:var(--tx2)">{{ (featured.author as any).nickname || (featured.author as any).name }}</span>
              <span class="dot"></span>
              <span style="font-size:11px; color:var(--tx3)">{{ new Date(featured.publishedAt).toLocaleDateString() }}</span>
            </div>
            <div style="margin-top:auto; display:flex; gap:8px">
              <button class="btn btn-p" @click="ui.openDetail('video', featured.id)">▶ 播放</button>
              <button class="btn btn-g">加入稍后观看</button>
            </div>
          </div>
        </div>
      </section>

      <!-- 列表 -->
      <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(260px,1fr)); gap:14px">
        <article v-for="v in rest" :key="v.id" class="card" style="padding:0; overflow:hidden; cursor:pointer"
                 @click="ui.openDetail('video', v.id)">
          <div style="position:relative; aspect-ratio:16/9; background:#000">
            <img v-if="v.cover" :src="v.cover" alt="" style="width:100%; height:100%; object-fit:cover" />
            <div style="position:absolute; bottom:6px; right:6px; background:rgba(0,0,0,.7); padding:1px 6px; border-radius:3px; font-size:10.5px">{{ dur(v.duration) }}</div>
          </div>
          <div style="padding:10px 12px">
            <div class="ptitle" style="font-size:13px; margin:0 0 6px">{{ v.title }}</div>
            <div class="pmeta" style="margin:0">
              <div class="ava a20" style="background:linear-gradient(135deg,#5a9fd4,#2a5aa0)">{{ (v.author as any).nickname?.[0] || 'U' }}</div>
              <span style="font-size:11px; color:var(--tx2)">{{ (v.author as any).nickname || (v.author as any).name }}</span>
              <span class="dot"></span>
              <span style="font-size:11px; color:var(--tx3)">👁 {{ v.views }}</span>
            </div>
          </div>
        </article>
        <div v-if="!loading && !videos.length" style="grid-column:1/-1; text-align:center; padding:40px; color:var(--tx3)">暂无视频</div>
      </div>
    </div>
  </div>
</template>
