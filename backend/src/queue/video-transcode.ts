import { Queue, Worker, type WorkerOptions } from 'bullmq'
import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { env } from '../config/index.js'
import { redis } from '../db/redis.js'
import { prisma } from '../db/prisma.js'

export interface VideoTranscodeJobData {
  videoId: string
  sourceUrl: string  // 形如 /uploads/2026-05-25/abc.mp4
}

const QUEUE = 'video-transcode'

function dupConnection() {
  return redis.duplicate({
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: false
  })
}

export const videoTranscodeQueue = new Queue<VideoTranscodeJobData>(QUEUE, {
  connection: dupConnection(),
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 30_000 },
    removeOnComplete: 200,
    removeOnFail: 500
  }
})

export async function enqueueVideoTranscode(data: VideoTranscodeJobData) {
  await videoTranscodeQueue.add('transcode', data, { jobId: `transcode:${data.videoId}` })
}

// ── 工具：检测 ffmpeg 是否可用 ──────────────────────────────────────────────────
async function checkFfmpeg(): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-version'])
    p.on('error', () => resolve(false))
    p.on('exit', (code) => resolve(code === 0))
  })
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    p.stderr.on('data', (d) => { stderr += d.toString() })
    p.on('error', reject)
    p.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-500)}`))
    })
  })
}

// 三档目标：保留比原始更小或相近的档位
const LADDER: Array<{ name: string; height: number; vBitrate: string; aBitrate: string; bandwidth: number }> = [
  { name: '1080p', height: 1080, vBitrate: '4500k', aBitrate: '128k', bandwidth: 5_000_000 },
  { name: '720p',  height: 720,  vBitrate: '2500k', aBitrate: '128k', bandwidth: 2_800_000 },
  { name: '480p',  height: 480,  vBitrate: '1200k', aBitrate: '96k',  bandwidth: 1_400_000 },
  { name: '360p',  height: 360,  vBitrate: '700k',  aBitrate: '64k',  bandwidth: 800_000 }
]

export function createVideoTranscodeWorker(): Worker<VideoTranscodeJobData> {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const uploadsRoot = path.resolve(here, '../../', env.UPLOAD_DIR)

  const opts: WorkerOptions = {
    connection: dupConnection(),
    concurrency: 1  // 转码 CPU 密集，单并发
  }

  const worker = new Worker<VideoTranscodeJobData>(QUEUE, async (job) => {
    const { videoId, sourceUrl } = job.data
    await prisma.video.update({ where: { id: videoId }, data: { transcodingStatus: 'processing' } }).catch(() => undefined)

    const hasFfmpeg = await checkFfmpeg()
    if (!hasFfmpeg) {
      const msg = 'ffmpeg not installed; HLS skipped (video remains playable via original playUrl)'
      await prisma.video.update({
        where: { id: videoId },
        data: { transcodingStatus: 'failed', transcodingError: msg }
      }).catch(() => undefined)
      return { skipped: true, reason: 'no-ffmpeg' }
    }

    // 源文件本地路径
    if (!sourceUrl.startsWith('/uploads/')) {
      throw new Error(`unsupported sourceUrl: ${sourceUrl}`)
    }
    const sourcePath = path.join(uploadsRoot, sourceUrl.replace('/uploads/', ''))
    try {
      await fsp.access(sourcePath)
    } catch {
      throw new Error(`source file not found: ${sourcePath}`)
    }

    // 输出目录：uploads/hls/<videoId>/
    const outDir = path.join(uploadsRoot, 'hls', videoId)
    await fsp.mkdir(outDir, { recursive: true })

    // 探测源高度，决定生成哪些档位（不放大）
    const probeHeight = await probeVideoHeight(sourcePath).catch(() => 1080)
    const ladders = LADDER.filter((l) => l.height <= probeHeight)
    if (!ladders.length) ladders.push(LADDER[LADDER.length - 1])

    const variants: Array<{ quality: string; url: string; bandwidth: number }> = []
    for (const l of ladders) {
      const variantName = l.name
      const playlist = path.join(outDir, `${variantName}.m3u8`)
      const segments = path.join(outDir, `${variantName}_%03d.ts`)
      await runFfmpeg([
        '-y', '-i', sourcePath,
        '-vf', `scale=-2:${l.height}`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', l.vBitrate, '-maxrate', l.vBitrate, '-bufsize', l.vBitrate,
        '-c:a', 'aac', '-b:a', l.aBitrate,
        '-hls_time', '6', '-hls_playlist_type', 'vod',
        '-hls_segment_filename', segments,
        playlist
      ])
      variants.push({
        quality: l.name,
        url: `/uploads/hls/${videoId}/${variantName}.m3u8`,
        bandwidth: l.bandwidth
      })
    }

    // 写 master playlist
    const master = ['#EXTM3U', '#EXT-X-VERSION:3']
    for (const v of variants) {
      const height = LADDER.find((l) => l.name === v.quality)?.height || 720
      master.push(`#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${Math.round(height * 16 / 9)}x${height},NAME="${v.quality}"`)
      master.push(`${v.quality}.m3u8`)
    }
    const masterPath = path.join(outDir, 'master.m3u8')
    await fsp.writeFile(masterPath, master.join('\n') + '\n', 'utf8')

    await prisma.video.update({
      where: { id: videoId },
      data: {
        hlsUrl: `/uploads/hls/${videoId}/master.m3u8`,
        sources: variants as any,
        transcodingStatus: 'done',
        transcodingError: null
      }
    })
    return { variants: variants.length, hls: `/uploads/hls/${videoId}/master.m3u8` }
  }, opts)

  worker.on('failed', async (job, err) => {
    if (!job) return
    await prisma.video.update({
      where: { id: job.data.videoId },
      data: { transcodingStatus: 'failed', transcodingError: String(err.message || err).slice(0, 500) }
    }).catch(() => undefined)
  })

  return worker
}

function probeVideoHeight(file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', file])
    let out = ''
    p.stdout.on('data', (d) => { out += d.toString() })
    p.on('error', reject)
    p.on('exit', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe exit ${code}`))
      const h = parseInt(out.trim(), 10)
      resolve(Number.isFinite(h) ? h : 1080)
    })
  })
}
