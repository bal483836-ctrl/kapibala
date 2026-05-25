<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, computed, nextTick } from 'vue'
import Hls from 'hls.js'
import type { VideoSource, VideoChapter } from '@/types'
import type { DanmakuItem } from '@/api/endpoints'

const props = defineProps<{
  playUrl?: string | null
  hlsUrl?: string | null
  sources?: VideoSource[] | null
  poster?: string
  autoplay?: boolean
  duration?: number               // 用于进度条占位（未加载完前）
  chapters?: VideoChapter[] | null
  danmaku?: DanmakuItem[] | null
}>()
const emit = defineEmits<{
  (e: 'play'): void
  (e: 'pause'): void
  (e: 'timeupdate', t: number): void
  (e: 'ready', dur: number): void
  (e: 'send-danmaku', payload: { content: string; time: number; color: string; type: 'scroll' | 'top' | 'bottom' }): void
}>()

const wrapEl = ref<HTMLElement | null>(null)
const videoEl = ref<HTMLVideoElement | null>(null)
const danmakuLayerEl = ref<HTMLElement | null>(null)
let hls: Hls | null = null

/* ═══════════════════════ HLS / 画质 ═══════════════════════ */
const qualityLevels = ref<{ index: number; label: string }[]>([])
const currentQuality = ref(-1)
const showQualityMenu = ref(false)

function teardownHls() {
  if (hls) { hls.destroy(); hls = null }
  qualityLevels.value = []
  currentQuality.value = -1
}
function attach() {
  const video = videoEl.value
  if (!video) return
  teardownHls()
  if (props.hlsUrl && Hls.isSupported()) {
    hls = new Hls({ enableWorker: true })
    hls.loadSource(props.hlsUrl)
    hls.attachMedia(video)
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const levels = hls!.levels || []
      qualityLevels.value = [
        { index: -1, label: '自动' },
        ...levels.map((l, i) => ({
          index: i,
          label: l.name || (l.height ? `${l.height}p` : `${Math.round(l.bitrate / 1000)}k`)
        })).reverse()
      ]
      currentQuality.value = -1
    })
    return
  }
  if (props.hlsUrl && video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = props.hlsUrl
    return
  }
  if (props.playUrl) video.src = props.playUrl
}
function selectQuality(index: number) {
  if (!hls) return
  hls.currentLevel = index
  currentQuality.value = index
  showQualityMenu.value = false
}

/* ═══════════════════════ 控件状态 ═══════════════════════ */
const playing = ref(false)
const currentTime = ref(0)
const dur = ref(props.duration || 0)
const volume = ref(1)
const muted = ref(false)
const showVolume = ref(false)
const fullscreen = ref(false)
const pip = ref(false)
const danmakuVisible = ref(true)
const danmakuOpacity = ref(1)
const dmInputOpen = ref(false)
const dmText = ref('')
const dmColor = ref('#ffffff')
const dmType = ref<'scroll' | 'top' | 'bottom'>('scroll')

/* ═══════════════════════ 控件自动隐藏 ═══════════════════════ */
const controlsShown = ref(true)
let hideTimer: number | undefined
function showControls() {
  controlsShown.value = true
  if (hideTimer) window.clearTimeout(hideTimer)
  // 暂停时常驻
  if (!playing.value) return
  hideTimer = window.setTimeout(() => { controlsShown.value = false }, 2800)
}
function onMouseMove() { showControls() }
function onMouseLeave() {
  if (playing.value) controlsShown.value = false
}

/* ═══════════════════════ 视频事件 ═══════════════════════ */
function onLoadedMeta() {
  const v = videoEl.value!
  dur.value = v.duration || dur.value
  v.volume = volume.value
  v.muted = muted.value
  emit('ready', v.duration)
}
function onPlay() { playing.value = true; showControls(); emit('play') }
function onPause() { playing.value = false; controlsShown.value = true; emit('pause') }
function onTimeUpdate() {
  const v = videoEl.value!
  currentTime.value = v.currentTime
  emit('timeupdate', v.currentTime)
}
function onVolumeChange() {
  const v = videoEl.value!
  volume.value = v.volume
  muted.value = v.muted
}
function onEnterPip() { pip.value = true }
function onLeavePip() { pip.value = false }

/* ═══════════════════════ 操作 ═══════════════════════ */
function togglePlay() {
  const v = videoEl.value; if (!v) return
  if (v.paused) v.play().catch(() => undefined)
  else v.pause()
}
function seekTo(sec: number) {
  const v = videoEl.value; if (!v) return
  const t = Math.max(0, Math.min(sec, dur.value || sec))
  v.currentTime = t
  // 倒退时清空已显示弹幕
  resetDanmakuShown()
}
function onProgressClick(e: MouseEvent) {
  const bar = e.currentTarget as HTMLElement
  const rect = bar.getBoundingClientRect()
  const ratio = (e.clientX - rect.left) / rect.width
  seekTo(ratio * (dur.value || 0))
}
function changeVolume(v: number) {
  if (!videoEl.value) return
  videoEl.value.volume = Math.max(0, Math.min(1, v))
  if (videoEl.value.muted && v > 0) videoEl.value.muted = false
}
function toggleMute() {
  if (!videoEl.value) return
  videoEl.value.muted = !videoEl.value.muted
}
async function togglePip() {
  const v = videoEl.value; if (!v) return
  try {
    if ((document as any).pictureInPictureElement === v) {
      await (document as any).exitPictureInPicture()
    } else {
      await (v as any).requestPictureInPicture()
    }
  } catch { /* 浏览器不支持，静默 */ }
}
function toggleFullscreen() {
  const el = wrapEl.value; if (!el) return
  if (!document.fullscreenElement) {
    el.requestFullscreen?.().catch(() => undefined)
  } else {
    document.exitFullscreen?.().catch(() => undefined)
  }
}
function onFsChange() { fullscreen.value = !!document.fullscreenElement }
function toggleDanmaku() { danmakuVisible.value = !danmakuVisible.value }
function openDmInput() {
  if (!dmInputOpen.value) {
    dmInputOpen.value = true
    nextTick(() => {
      const el = document.querySelector<HTMLInputElement>('.vp-dm-input input')
      el?.focus()
    })
  } else {
    dmInputOpen.value = false
  }
}
function sendDanmaku() {
  const content = dmText.value.trim()
  if (!content) return
  emit('send-danmaku', {
    content,
    time: currentTime.value,
    color: dmColor.value,
    type: dmType.value
  })
  dmText.value = ''
}

/* ═══════════════════════ 弹幕渲染 ═══════════════════════ */
interface ShownDanmaku {
  id: string
  el: HTMLDivElement
  expireAt: number
}
const shownIds = new Set<string>()
const shownList: ShownDanmaku[] = []
const SCROLL_DURATION_MS = 10000
const FIXED_DURATION_MS = 4000
const LANE_COUNT = 12  // 滚动弹幕轨道数
const lanesEndAt: number[] = new Array(LANE_COUNT).fill(0)
const topLanesEndAt: number[] = new Array(LANE_COUNT).fill(0)
const bottomLanesEndAt: number[] = new Array(LANE_COUNT).fill(0)

function resetDanmakuShown() {
  shownIds.clear()
  for (const d of shownList) d.el.remove()
  shownList.length = 0
  for (let i = 0; i < LANE_COUNT; i++) {
    lanesEndAt[i] = 0
    topLanesEndAt[i] = 0
    bottomLanesEndAt[i] = 0
  }
}

function pickLane(type: 'scroll' | 'top' | 'bottom', estimatedWidth: number): number {
  const now = Date.now()
  const arr = type === 'scroll' ? lanesEndAt : type === 'top' ? topLanesEndAt : bottomLanesEndAt
  for (let i = 0; i < LANE_COUNT; i++) {
    if (arr[i] <= now) return i
  }
  // 全满 → 随机塞
  return Math.floor(Math.random() * LANE_COUNT)
  void estimatedWidth
}

function spawnDanmaku(d: DanmakuItem) {
  if (!danmakuLayerEl.value || !danmakuVisible.value) return
  const el = document.createElement('div')
  el.className = `vp-dm vp-dm-${d.type}`
  el.style.color = d.color || '#fff'
  el.style.opacity = String(danmakuOpacity.value)
  el.textContent = d.content
  const layer = danmakuLayerEl.value
  layer.appendChild(el)
  // 测量宽度
  const w = el.offsetWidth
  const layerW = layer.clientWidth
  const lane = pickLane(d.type, w)
  const laneHeight = 28
  const top = 6 + lane * laneHeight
  el.style.top = `${top}px`

  if (d.type === 'scroll') {
    el.style.left = `${layerW}px`
    el.style.setProperty('--end', `-${w + 40}px`)
    el.style.animation = `vp-dm-scroll ${SCROLL_DURATION_MS}ms linear forwards`
    // 占用计算：轨道下一次空出 = 现在 + (entry duration) where entry needs to be fully off the right edge
    const speed = (layerW + w) / SCROLL_DURATION_MS
    const occupyMs = (w + 40) / speed
    lanesEndAt[lane] = Date.now() + occupyMs
  } else {
    // 顶/底居中
    el.style.left = `50%`
    el.style.transform = `translateX(-50%)`
    if (d.type === 'bottom') { el.style.top = ''; el.style.bottom = `${6 + lane * laneHeight}px` }
    el.style.animation = `vp-dm-fade ${FIXED_DURATION_MS}ms ease forwards`
    const arr = d.type === 'top' ? topLanesEndAt : bottomLanesEndAt
    arr[lane] = Date.now() + FIXED_DURATION_MS
  }

  const expireAt = Date.now() + (d.type === 'scroll' ? SCROLL_DURATION_MS : FIXED_DURATION_MS)
  shownList.push({ id: d.id, el, expireAt })
  shownIds.add(d.id)
}

function gcDanmaku() {
  const now = Date.now()
  for (let i = shownList.length - 1; i >= 0; i--) {
    if (shownList[i].expireAt < now) {
      shownList[i].el.remove()
      shownList.splice(i, 1)
    }
  }
}

let rafId = 0
let lastTickedTime = 0
function tick() {
  if (danmakuVisible.value && playing.value && props.danmaku && props.danmaku.length) {
    const t = currentTime.value
    // 跨过时间点：触发那些 lastTickedTime < d.time <= t
    if (t < lastTickedTime - 0.5) {
      // 倒退/跳转
      resetDanmakuShown()
      lastTickedTime = t
    }
    const from = lastTickedTime
    for (const d of props.danmaku) {
      if (d.time > from && d.time <= t && !shownIds.has(d.id)) {
        spawnDanmaku(d)
      }
    }
    lastTickedTime = t
    gcDanmaku()
  }
  rafId = requestAnimationFrame(tick)
}

// 外部新发的弹幕：立刻显示
function pushDanmaku(d: DanmakuItem) {
  if (danmakuVisible.value && playing.value) spawnDanmaku(d)
}

/* ═══════════════════════ 暴露给父组件 ═══════════════════════ */
defineExpose({ seekTo, pushDanmaku, videoEl })

/* ═══════════════════════ 生命周期 ═══════════════════════ */
const onDocClick = (e: MouseEvent) => {
  const t = e.target as HTMLElement
  if (!t.closest('.vp-quality')) showQualityMenu.value = false
  if (!t.closest('.vp-volume')) showVolume.value = false
}
const onKey = (e: KeyboardEvent) => {
  if (!wrapEl.value) return
  if (!wrapEl.value.matches(':hover') && !fullscreen.value) return
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return
  if (e.code === 'Space') { e.preventDefault(); togglePlay() }
  if (e.code === 'ArrowLeft') seekTo(currentTime.value - 5)
  if (e.code === 'ArrowRight') seekTo(currentTime.value + 5)
  if (e.code === 'KeyF') toggleFullscreen()
  if (e.code === 'KeyM') toggleMute()
}

onMounted(() => {
  attach()
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onKey)
  document.addEventListener('fullscreenchange', onFsChange)
  videoEl.value?.addEventListener('enterpictureinpicture', onEnterPip)
  videoEl.value?.addEventListener('leavepictureinpicture', onLeavePip)
  rafId = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  teardownHls()
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('fullscreenchange', onFsChange)
  cancelAnimationFrame(rafId)
  resetDanmakuShown()
})
watch(() => [props.hlsUrl, props.playUrl], attach)

/* 进度条章节标记 */
const chapterMarkers = computed(() => {
  if (!props.chapters || !dur.value) return []
  return props.chapters
    .filter((c) => c.time > 0 && c.time < dur.value)
    .map((c) => ({ left: (c.time / dur.value) * 100, title: c.title }))
})
function fmtTime(s: number) {
  const sec = Math.max(0, Math.floor(s))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const ss = sec % 60
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}`
  return `${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}`
}
const progressPct = computed(() => dur.value ? (currentTime.value / dur.value) * 100 : 0)
</script>

<template>
  <div
    class="vp-wrap"
    ref="wrapEl"
    :class="{ 'controls-hidden': !controlsShown }"
    @mousemove="onMouseMove"
    @mouseleave="onMouseLeave"
  >
    <video
      ref="videoEl"
      class="vp-el"
      :autoplay="autoplay"
      :poster="poster"
      controlsList="nodownload noremoteplayback"
      @contextmenu.prevent
      @loadedmetadata="onLoadedMeta"
      @play="onPlay"
      @pause="onPause"
      @timeupdate="onTimeUpdate"
      @volumechange="onVolumeChange"
      @click="togglePlay"
    ></video>

    <!-- 弹幕层 -->
    <div ref="danmakuLayerEl" class="vp-danmaku-layer" :class="{ hidden: !danmakuVisible }"></div>

    <!-- 中央播放图标（暂停时显示） -->
    <button v-show="!playing && (playUrl || hlsUrl)" class="vp-center-play" @click.stop="togglePlay" title="播放">
      <svg width="56" height="56" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
    </button>

    <!-- 控件栏 -->
    <div class="vp-controls" @click.stop>
      <!-- 进度条 -->
      <div class="vp-progress" @click="onProgressClick">
        <div class="vp-progress-bg"></div>
        <div class="vp-progress-fill" :style="{ width: progressPct + '%' }"></div>
        <div
          v-for="(m, i) in chapterMarkers"
          :key="i"
          class="vp-chap-marker"
          :style="{ left: m.left + '%' }"
          :title="m.title"
        ></div>
        <div class="vp-progress-thumb" :style="{ left: progressPct + '%' }"></div>
      </div>

      <!-- 控件行 -->
      <div class="vp-row">
        <!-- 左侧：播放/时间 -->
        <button class="vp-btn" @click="togglePlay" :title="playing ? '暂停' : '播放'">
          <svg v-if="!playing" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>
        </button>
        <span class="vp-time">{{ fmtTime(currentTime) }} / {{ fmtTime(dur) }}</span>

        <div class="vp-spacer"></div>

        <!-- 右侧：弹幕输入 + 弹幕开关 + 音量 + 画质 + 小窗 + 全屏 -->
        <div v-if="dmInputOpen" class="vp-dm-input">
          <input
            v-model="dmText"
            maxlength="100"
            placeholder="发个友善的弹幕…"
            @keydown.enter="sendDanmaku()"
            @keydown.esc="dmInputOpen = false"
          />
          <select v-model="dmType" class="vp-dm-sel" title="类型">
            <option value="scroll">滚动</option>
            <option value="top">顶部</option>
            <option value="bottom">底部</option>
          </select>
          <input type="color" v-model="dmColor" class="vp-dm-color" title="颜色" />
          <button class="vp-btn vp-btn-send" :disabled="!dmText.trim()" @click="sendDanmaku()">发送</button>
        </div>

        <button class="vp-btn" :class="{ active: dmInputOpen }" @click="openDmInput()" title="发弹幕">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
        </button>

        <button class="vp-btn" :class="{ active: danmakuVisible }" @click="toggleDanmaku()" :title="danmakuVisible ? '关闭弹幕' : '开启弹幕'">
          <svg v-if="danmakuVisible" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="6" width="18" height="12" rx="2"/>
            <circle cx="8" cy="11" r="1.2" fill="currentColor"/>
            <path d="M12 11h6M12 14h4" />
          </svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="6" width="18" height="12" rx="2"/>
            <line x1="4" y1="6" x2="20" y2="18"/>
          </svg>
        </button>

        <!-- 音量 -->
        <div class="vp-volume" @mouseenter="showVolume = true" @mouseleave="showVolume = false">
          <button class="vp-btn" @click="toggleMute()" :title="muted ? '取消静音' : '静音'">
            <svg v-if="muted || volume === 0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/>
              <line x1="23" y1="9" x2="17" y2="15"/>
              <line x1="17" y1="9" x2="23" y2="15"/>
            </svg>
            <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/>
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>
            </svg>
          </button>
          <div v-show="showVolume" class="vp-volume-slider">
            <input
              type="range" min="0" max="1" step="0.05"
              :value="muted ? 0 : volume"
              @input="(e: Event) => changeVolume(Number((e.target as HTMLInputElement).value))"
            />
          </div>
        </div>

        <!-- 画质 -->
        <div v-if="qualityLevels.length > 1" class="vp-quality">
          <button class="vp-btn vp-btn-text" @click.stop="showQualityMenu = !showQualityMenu" title="清晰度">
            {{ qualityLevels.find(q => q.index === currentQuality)?.label || '自动' }}
          </button>
          <div v-if="showQualityMenu" class="vp-menu vp-quality-menu">
            <button
              v-for="q in qualityLevels"
              :key="q.index"
              class="vp-menu-item"
              :class="{ on: q.index === currentQuality }"
              @click.stop="selectQuality(q.index)"
            >{{ q.label }}</button>
          </div>
        </div>

        <!-- 小窗 -->
        <button class="vp-btn" :class="{ active: pip }" @click="togglePip()" title="小窗播放">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="14" rx="2"/>
            <rect x="13" y="11" width="7" height="6" rx="1" fill="currentColor" stroke="none"/>
          </svg>
        </button>

        <!-- 全屏 -->
        <button class="vp-btn" @click="toggleFullscreen()" :title="fullscreen ? '退出全屏' : '全屏'">
          <svg v-if="!fullscreen" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6"/>
          </svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6"/>
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vp-wrap {
  position: relative; width: 100%; height: 100%;
  background: #000; overflow: hidden; user-select: none;
}
.vp-el { width: 100%; height: 100%; object-fit: contain; background: #000; display: block; cursor: pointer; }

/* 中央播放按钮 */
.vp-center-play {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: 80px; height: 80px; border-radius: 50%;
  background: rgba(0,0,0,.5); color: #fff; border: none;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; backdrop-filter: blur(8px);
  transition: background .15s;
}
.vp-center-play:hover { background: rgba(0,0,0,.7); }

/* 弹幕层 */
.vp-danmaku-layer {
  position: absolute; inset: 0;
  pointer-events: none; overflow: hidden;
  font-family: var(--fn, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif);
}
.vp-danmaku-layer.hidden :deep(.vp-dm) { visibility: hidden; }
:global(.vp-dm) {
  position: absolute; white-space: nowrap;
  font-size: 22px; font-weight: 600;
  text-shadow: 1px 1px 2px rgba(0,0,0,.85);
  line-height: 24px;
}
@keyframes vp-dm-scroll {
  from { transform: translateX(0); }
  to   { transform: translateX(var(--end)); }
}
@keyframes vp-dm-fade {
  0%   { opacity: 0; }
  10%  { opacity: 1; }
  85%  { opacity: 1; }
  100% { opacity: 0; }
}

/* 控件栏（覆盖视频底部） */
.vp-controls {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 0 12px 8px;
  background: linear-gradient(0deg, rgba(0,0,0,.7), rgba(0,0,0,0));
  color: #fff; z-index: 10;
  transition: opacity .2s, transform .2s;
}
.vp-wrap.controls-hidden .vp-controls { opacity: 0; transform: translateY(8px); pointer-events: none; }
.vp-wrap.controls-hidden { cursor: none; }
.vp-wrap.controls-hidden .vp-center-play { display: none; }

/* 进度条 */
.vp-progress {
  position: relative; height: 18px; cursor: pointer;
  display: flex; align-items: center;
}
.vp-progress-bg, .vp-progress-fill {
  position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%);
  height: 3px; border-radius: 2px;
  transition: height .15s;
}
.vp-progress-bg { background: rgba(255,255,255,.25); right: 0; }
.vp-progress-fill { background: var(--amber, #d4844a); width: 0; right: auto; }
.vp-progress:hover .vp-progress-bg,
.vp-progress:hover .vp-progress-fill { height: 5px; }
.vp-progress-thumb {
  position: absolute; top: 50%; transform: translate(-50%, -50%);
  width: 12px; height: 12px; border-radius: 50%;
  background: var(--amber, #d4844a); opacity: 0;
  transition: opacity .15s;
}
.vp-progress:hover .vp-progress-thumb { opacity: 1; }
.vp-chap-marker {
  position: absolute; top: 50%; transform: translate(-50%, -50%);
  width: 3px; height: 9px; background: rgba(255,255,255,.85);
  border-radius: 1px; pointer-events: auto;
}

/* 控件行 */
.vp-row { display: flex; align-items: center; gap: 8px; padding: 6px 0 2px; flex-wrap: nowrap; }
.vp-time { font-size: 12px; color: rgba(255,255,255,.92); font-variant-numeric: tabular-nums; }
.vp-spacer { flex: 1; }
.vp-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; padding: 0;
  background: transparent; border: none; color: #fff; cursor: pointer;
  border-radius: 6px; transition: background .12s;
}
.vp-btn:hover { background: rgba(255,255,255,.15); }
.vp-btn.active { color: var(--amber, #d4844a); }
.vp-btn:disabled { opacity: .5; cursor: not-allowed; }
.vp-btn-text { width: auto; padding: 0 8px; font-size: 12px; }
.vp-btn-send { background: var(--amber, #d4844a); color: #fff; width: auto; padding: 0 10px; font-size: 12px; }
.vp-btn-send:hover { background: rgba(212,132,74,.85); }

/* 音量 */
.vp-volume { position: relative; display: flex; align-items: center; }
.vp-volume-slider {
  position: absolute; bottom: 36px; left: 50%; transform: translateX(-50%);
  background: rgba(20,20,22,.92); padding: 10px 8px; border-radius: 8px;
  border: .5px solid rgba(255,255,255,.12);
  backdrop-filter: blur(8px);
}
.vp-volume-slider input[type=range] {
  writing-mode: vertical-lr;
  -webkit-appearance: slider-vertical;
  appearance: slider-vertical;
  width: 4px; height: 80px;
  accent-color: var(--amber, #d4844a);
}

/* 画质菜单 */
.vp-quality { position: relative; }
.vp-menu {
  position: absolute; bottom: 36px; right: 0;
  background: rgba(20,20,22,.95); border: .5px solid rgba(255,255,255,.12);
  border-radius: 8px; padding: 4px; min-width: 88px;
  display: flex; flex-direction: column;
  backdrop-filter: blur(12px);
  box-shadow: 0 6px 20px rgba(0,0,0,.4);
}
.vp-menu-item {
  background: transparent; border: none; color: #fff; font-size: 12px;
  padding: 6px 12px; text-align: left; border-radius: 4px; cursor: pointer;
}
.vp-menu-item:hover { background: rgba(255,255,255,.08); }
.vp-menu-item.on { background: rgba(212,132,74,.35); color: #fff; }

/* 弹幕输入 */
.vp-dm-input {
  display: flex; align-items: center; gap: 4px;
  background: rgba(255,255,255,.08); border-radius: 6px;
  padding: 2px 4px 2px 8px;
  border: .5px solid rgba(255,255,255,.16);
}
.vp-dm-input input[type="text"], .vp-dm-input input:not([type="color"]) {
  width: 180px; height: 26px;
  background: transparent; border: none; color: #fff; font-size: 12px;
  outline: none;
}
.vp-dm-input input::placeholder { color: rgba(255,255,255,.5); }
.vp-dm-sel {
  height: 24px; background: rgba(0,0,0,.4); color: #fff;
  border: .5px solid rgba(255,255,255,.18); border-radius: 4px;
  font-size: 11px; outline: none; padding: 0 4px;
}
.vp-dm-color {
  width: 22px; height: 22px; padding: 0; border: none;
  background: transparent; cursor: pointer;
}
</style>

<style>
/* 弹幕节点用全局样式（动态创建于 layer 中） */
.vp-dm {
  position: absolute; white-space: nowrap;
  font-size: 22px; font-weight: 600;
  text-shadow: 1px 1px 2px rgba(0,0,0,.85);
  line-height: 24px;
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
</style>
