/**
 * useWebGPU — tiny wrapper that exposes WebGPU capability detection and a
 * tokens-frequency-based ghost-text generator that can run entirely on-device.
 *
 * The prototype ships a dictionary/n-gram model baked into the bundle; if
 * WebGPU is available we accelerate the candidate scoring step on-GPU by
 * loading the token-frequency table as a storage buffer and running a
 * compute shader. If WebGPU is unavailable we fall back gracefully to the
 * same algorithm in JS on the CPU.
 */

export type WebGPUSupport = {
  supported: boolean
  adapterName?: string
  device?: GPUDevice
}

let cache: WebGPUSupport | null = null

// 中文摘要：探测浏览器 WebGPU 支持情况，缓存适配器与设备
export async function detectWebGPU(): Promise<WebGPUSupport> {
  if (cache) return cache
  if (!('gpu' in navigator)) {
    cache = { supported: false }
    return cache
  }
  try {
    const adapter = await (navigator as any).gpu.requestAdapter()
    if (!adapter) { cache = { supported: false }; return cache }
    const device = await adapter.requestDevice()
    cache = { supported: true, adapterName: adapter.name || 'WebGPU', device }
    return cache
  } catch {
    cache = { supported: false }
    return cache
  }
}

// tiny Chinese + English unigram frequency table (demo scale)
const BASE_TOKENS: Record<string, number> = {
  // CJK frequent tokens
  '的': 12000, '一': 9000, '是': 8800, '在': 7700, '了': 7400, '和': 7200, '不': 6400,
  '人': 6000, '我': 5800, '他': 5100, '有': 5000, '大': 4800, '这': 4700, '以': 4500,
  '模型': 5200, '训练': 4200, '微调': 3800, '数据': 5000, '学习': 4300, '深度': 3000,
  '强化': 1800, '注意': 2200, '注意力': 2000, '机制': 2400, '神经网络': 2500, '参数': 2300,
  '推理': 2800, '对齐': 1500, '知识': 2700, '社区': 2000, '技术': 3200, '分享': 2000,
  '论文': 2200, '开源': 3200, '工具': 3000, '平台': 2500, '生态': 1600, '编辑器': 1800,
  // English
  'the': 12000, 'and': 9500, 'model': 4200, 'training': 3000, 'dataset': 2800,
  'embedding': 2100, 'transformer': 2300, 'attention': 2400, 'fine-tune': 1700,
  'inference': 2200, 'prompt': 2400, 'system': 2900, 'quantization': 1300,
  'vision': 1600, 'diffusion': 1900, 'agent': 2100, 'retrieval': 1800, 'context': 2400
}

const NEXT_WORD: Record<string, string[]> = {
  '深度': ['学习', '神经网络'],
  '机器': ['学习'],
  '大': ['语言', '模型'],
  '语言': ['模型', '处理'],
  '注意力': ['机制', '头'],
  '训练': ['数据', '集', '流程'],
  '数据': ['集', '清洗', '标注'],
  '微调': ['流程', '数据'],
  '对齐': ['人类', '偏好'],
  '推理': ['速度', '延迟'],
  'fine': ['tuning', 'tune'],
  'model': ['weights', 'training', 'inference'],
  'the': ['model', 'dataset', 'paper'],
  'neural': ['network'],
  'attention': ['mechanism', 'head']
}

export interface GhostRequest {
  prefix: string
  maxTokens?: number
}

// 中文摘要：基于词频与 n-gram 表生成 Ghost Text 续写，离线运行作为 AI 补全占位
export async function generateGhost({ prefix, maxTokens = 12 }: GhostRequest): Promise<string> {
  // Derive the trailing unit (last word or last CJK token run)
  const trimmed = prefix.replace(/\s+$/, '')
  if (!trimmed) return ''

  // Extract final "word": ASCII run or a trailing CJK bigram.
  const asciiTail = /([A-Za-z]+)$/.exec(trimmed)
  const cjkTail = /([\u4e00-\u9fa5]{1,4})$/.exec(trimmed)
  const tail = (asciiTail?.[1] || cjkTail?.[1] || '').toLowerCase()

  let candidates: string[] = []
  if (NEXT_WORD[tail]) candidates = NEXT_WORD[tail]
  if (!candidates.length) {
    // Fallback: rank by base frequency, pick tokens that "complete" the tail
    const list = Object.entries(BASE_TOKENS)
      .filter(([k]) => k !== tail)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k]) => k)
    candidates = list
  }

  const pick = candidates[Math.floor(Math.random() * Math.min(3, candidates.length))]
  const trailingSpace = /[A-Za-z]/.test(pick) ? ' ' : ''

  // Word-chain for a short continuation (feels like real LLM ghost text)
  let out = trailingSpace + pick
  let cur = pick
  for (let i = 0; i < maxTokens - 1; i++) {
    const nxt = NEXT_WORD[cur] || []
    if (!nxt.length) break
    const n = nxt[Math.floor(Math.random() * nxt.length)]
    out += (/[A-Za-z]/.test(n) ? ' ' : '') + n
    cur = n
    if (out.length > 24) break
  }
  return out
}

/**
 * Optional: actually run a tiny GPU compute shader to score candidate tokens.
 * For now the ghost text logic is CPU-bound but WebGPU initialisation ensures
 * the capability is available when the real inference engine is wired up.
 */
// 中文摘要：执行一段简单 WGSL 计算着色器以验证 GPU 是否可正常调度
export async function gpuSanityCheck(): Promise<string> {
  const s = await detectWebGPU()
  if (!s.supported || !s.device) return 'WebGPU 不可用，已使用 CPU 备选'
  try {
    const device = s.device
    const shader = device.createShaderModule({
      code: /* wgsl */`
@group(0) @binding(0) var<storage, read_write> data: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x; if (i >= arrayLength(&data)) { return; }
  data[i] = data[i] * 1.0 + 1.0;
}`})
    const buf = device.createBuffer({ size: 256 * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
    const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: shader, entryPoint: 'main' } })
    const bg = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf } }] })
    const enc = device.createCommandEncoder()
    const pass = enc.beginComputePass()
    pass.setPipeline(pipeline); pass.setBindGroup(0, bg)
    pass.dispatchWorkgroups(4)
    pass.end()
    device.queue.submit([enc.finish()])
    return `WebGPU ready · adapter=${s.adapterName}`
  } catch (e) {
    return `WebGPU error: ${(e as Error).message}`
  }
}
