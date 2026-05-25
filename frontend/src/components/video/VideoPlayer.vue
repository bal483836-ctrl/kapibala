<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import Hls from 'hls.js'
import type { VideoSource } from '@/types'

const props = defineProps<{
  playUrl?: string | null
  hlsUrl?: string | null
  sources?: VideoSource[] | null
  poster?: string
  autoplay?: boolean
}>()
const emit = defineEmits<{
  (e: 'play'): void
  (e: 'timeupdate', t: number): void
  (e: 'ready', dur: number): void
}>()

const videoEl = ref<HTMLVideoElement | null>(null)
let hls: Hls | null = null

/* 画质菜单状态：
 * -1 表示 AUTO（hls.js 自动切换）
 * 0+ 表示固定到 hls.levels 数组的索引
 */
const showQualityMenu = ref(false)
const qualityLevels = ref<{ index: number; label: string }[]>([])  // index=-1 为 AUTO
const currentQuality = ref(-1)

function teardownHls() {
  if (hls) { hls.destroy(); hls = null }
  qualityLevels.value = []
  currentQuality.value = -1
}

function attach() {
  const video = videoEl.value
  if (!video) return
  teardownHls()

  // 优先使用 HLS（多码率）；否则回落到原始 playUrl
  if (props.hlsUrl) {
    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false })
      hls.loadSource(props.hlsUrl)
      hls.attachMedia(video)
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const levels = hls!.levels || []
        qualityLevels.value = [
          { index: -1, label: '自动' },
          ...levels.map((l, i) => ({
            index: i,
            label: l.name || `${l.height}p` || `${Math.round(l.bitrate / 1000)}k`
          })).reverse()
        ]
        currentQuality.value = -1
      })
      return
    }
    // Safari 原生支持 HLS
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = props.hlsUrl
      return
    }
  }
  // 回落到 mp4 原画
  if (props.playUrl) video.src = props.playUrl
}

function selectQuality(index: number) {
  if (!hls) return
  hls.currentLevel = index  // -1=auto, 否则锁定
  currentQuality.value = index
  showQualityMenu.value = false
}

function onPlay() { emit('play') }
function onTimeUpdate() {
  if (videoEl.value) emit('timeupdate', videoEl.value.currentTime)
}
function onLoadedMeta() {
  if (videoEl.value) emit('ready', videoEl.value.duration)
}

// 父组件可调用：seek 到某秒
function seekTo(sec: number) {
  if (!videoEl.value) return
  videoEl.value.currentTime = Math.max(0, sec)
  if (videoEl.value.paused) videoEl.value.play().catch(() => undefined)
}
defineExpose({ seekTo, videoEl })

onMounted(attach)
onBeforeUnmount(teardownHls)
watch(() => [props.hlsUrl, props.playUrl], attach)

// 点击其他位置关闭菜单
function onDocClick(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (!t.closest('.vp-quality')) showQualityMenu.value = false
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
</script>

<template>
  <div class="vp-wrap">
    <video
      ref="videoEl"
      class="vp-el"
      controls
      :autoplay="autoplay"
      :poster="poster"
      controlsList="nodownload noremoteplayback noplaybackrate"
      disablePictureInPicture
      @contextmenu.prevent
      @play="onPlay"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoadedMeta"
    ></video>
    <!-- 画质按钮：仅在有 HLS levels 时显示 -->
    <div v-if="qualityLevels.length > 1" class="vp-quality">
      <button class="vp-quality-btn" @click.stop="showQualityMenu = !showQualityMenu">
        {{ qualityLevels.find(q => q.index === currentQuality)?.label || '自动' }}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div v-if="showQualityMenu" class="vp-quality-menu">
        <button
          v-for="q in qualityLevels"
          :key="q.index"
          class="vp-quality-item"
          :class="{ on: q.index === currentQuality }"
          @click.stop="selectQuality(q.index)"
        >{{ q.label }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vp-wrap { position: relative; width: 100%; height: 100%; }
.vp-el { width: 100%; height: 100%; object-fit: contain; background: #000; }

/* 画质按钮悬浮在右上角；进入全屏时 video 会接管，按钮看不到（已知限制） */
.vp-quality { position: absolute; top: 10px; right: 10px; z-index: 5; }
.vp-quality-btn {
  display: inline-flex; align-items: center; gap: 4px;
  height: 26px; padding: 0 9px;
  border-radius: 6px;
  background: rgba(0,0,0,.6); color: #fff;
  border: .5px solid rgba(255,255,255,.18);
  font-size: 11px; cursor: pointer;
  backdrop-filter: blur(8px);
}
.vp-quality-btn:hover { background: rgba(0,0,0,.78); }
.vp-quality-menu {
  position: absolute; right: 0; top: 32px; min-width: 88px;
  background: rgba(20,20,22,.95); border: .5px solid rgba(255,255,255,.12);
  border-radius: 8px; padding: 4px;
  display: flex; flex-direction: column;
  backdrop-filter: blur(12px);
  box-shadow: 0 6px 20px rgba(0,0,0,.4);
}
.vp-quality-item {
  background: transparent; border: none;
  color: #fff; font-size: 12px;
  padding: 6px 12px; text-align: left;
  border-radius: 4px; cursor: pointer;
}
.vp-quality-item:hover { background: rgba(255,255,255,.08); }
.vp-quality-item.on { background: rgba(212,132,74,.35); color: #fff; }
</style>
