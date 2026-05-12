/**
 * Idea App Runtime Service
 * ─────────────────────────────────────────────────────────────────────────────
 * 管理 Idea 应用的构建、部署、启动、停止、重启等生命周期。
 *
 * 两种运行模式：
 * 1. EXTERNAL — 用户自行部署，填写外部 URL，平台仅做 iframe 嵌入
 * 2. CONTAINER — 平台容器化运行：接收代码包 → 构建 Docker 镜像 → 启动容器 → 反向代理
 *
 * 容器调度通过 Docker Engine API（HTTP）实现，支持本地 Unix Socket 和远程 TCP 连接。
 *
 * 环境变量：
 *   DOCKER_HOST — Docker Engine 地址，默认 unix:///var/run/docker.sock
 *   IDEA_RUNTIME_BASE_URL — 平台基础域名，用于生成容器访问 URL
 *   IDEA_RUNTIME_NETWORK — Docker 网络名称，默认 kapibala-ideas
 *   IDEA_RUNTIME_PORT_RANGE_START — 动态端口分配起始，默认 10000
 *   IDEA_RUNTIME_PORT_RANGE_END — 动态端口分配结束，默认 20000
 */

import type { FastifyInstance } from 'fastify'
import { pipeline } from 'node:stream/promises'
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import crypto from 'node:crypto'

// ── 类型定义 ──────────────────────────────────────────────────────────────────

export interface BuildConfig {
  ideaId: string
  sdk: string            // GRADIO | STREAMLIT | DOCKER | STATIC | CUSTOM
  codeArchiveUrl: string // S3 上的代码压缩包 URL
  entryFile?: string     // 入口文件
  runtimeVersion?: string // python:3.11 / node:20
  containerPort?: number  // 应用监听端口
  containerMemory?: number // 内存限制 MB
  containerCpu?: number   // CPU 核数
  containerEnv?: Array<{ key: string; value: string }> // 环境变量
}

export interface ContainerInfo {
  containerId: string
  containerUrl: string
  status: 'running' | 'stopped' | 'error'
  port: number
}

export interface BuildResult {
  success: boolean
  containerId?: string
  containerUrl?: string
  logs: string
  error?: string
}

// ── SDK 默认配置 ──────────────────────────────────────────────────────────────

const SDK_DEFAULTS: Record<string, { port: number; runtime: string; entry: string; baseImage: string }> = {
  GRADIO: { port: 7860, runtime: 'python:3.11', entry: 'app.py', baseImage: 'python:3.11-slim' },
  STREAMLIT: { port: 8501, runtime: 'python:3.11', entry: 'app.py', baseImage: 'python:3.11-slim' },
  DOCKER: { port: 8080, runtime: 'docker', entry: 'Dockerfile', baseImage: '' },
  STATIC: { port: 80, runtime: 'nginx', entry: 'index.html', baseImage: 'nginx:alpine' },
  CUSTOM: { port: 8080, runtime: 'python:3.11', entry: 'app.py', baseImage: 'python:3.11-slim' },
}

// ── Docker Engine HTTP Client ────────────────────────────────────────────────

class DockerClient {
  private socketPath: string | null = null
  private httpBase: string | null = null

  constructor() {
    const dockerHost = process.env.DOCKER_HOST || 'unix:///var/run/docker.sock'
    if (dockerHost.startsWith('unix://')) {
      this.socketPath = dockerHost.slice(7)
    } else if (dockerHost.startsWith('tcp://') || dockerHost.startsWith('http://') || dockerHost.startsWith('https://')) {
      this.httpBase = dockerHost.replace('tcp://', 'http://')
    } else {
      this.socketPath = '/var/run/docker.sock'
    }
  }

  private async request(method: string, path: string, body?: unknown, stream = false): Promise<any> {
    const headers: Record<string, string> = {}
    let bodyStr: string | undefined

    if (body) {
      headers['Content-Type'] = 'application/json'
      bodyStr = JSON.stringify(body)
    }

    if (this.socketPath) {
      // Unix socket via Node.js fetch with custom agent
      const url = `http://localhost${path}`
      const response = await fetch(url, {
        method,
        headers,
        body: bodyStr,
        // @ts-expect-error Node.js specific option for unix socket
        dispatcher: await this.getUnixDispatcher(),
      })
      if (stream) return response
      const text = await response.text()
      if (!response.ok) {
        throw new Error(`Docker API error (${response.status}): ${text.slice(0, 500)}`)
      }
      return text ? JSON.parse(text) : null
    } else {
      const url = `${this.httpBase}${path}`
      const response = await fetch(url, { method, headers, body: bodyStr })
      if (stream) return response
      const text = await response.text()
      if (!response.ok) {
        throw new Error(`Docker API error (${response.status}): ${text.slice(0, 500)}`)
      }
      return text ? JSON.parse(text) : null
    }
  }

  private async getUnixDispatcher() {
    const { Agent } = await import('undici')
    return new Agent({
      connect: { socketPath: this.socketPath! }
    })
  }

  async ping(): Promise<boolean> {
    try {
      await this.request('GET', '/_ping')
      return true
    } catch {
      return false
    }
  }

  async buildImage(contextTarPath: string, imageName: string): Promise<string> {
    const fs = await import('node:fs')
    const tarBuffer = fs.readFileSync(contextTarPath)

    const url = this.socketPath
      ? `http://localhost/build?t=${encodeURIComponent(imageName)}&rm=true`
      : `${this.httpBase}/build?t=${encodeURIComponent(imageName)}&rm=true`

    const fetchOptions: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-tar' },
      body: tarBuffer,
    }

    if (this.socketPath) {
      // @ts-expect-error
      fetchOptions.dispatcher = await this.getUnixDispatcher()
    }

    const response = await fetch(url, fetchOptions)
    if (!response.ok) {
      const text = await response.text()
      throw new Error(`Docker build failed (${response.status}): ${text.slice(0, 500)}`)
    }

    // 读取构建流输出
    const text = await response.text()
    const lines = text.split('\n').filter(Boolean)
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line)
        if (parsed.error) throw new Error(`Docker build error: ${parsed.error}`)
      } catch (e: any) {
        if (e.message?.startsWith('Docker build error')) throw e
      }
    }

    return imageName
  }

  async createContainer(options: {
    Image: string
    name: string
    ExposedPorts: Record<string, object>
    HostConfig: {
      PortBindings: Record<string, Array<{ HostPort: string }>>
      Memory?: number
      NanoCpus?: number
      NetworkMode?: string
      RestartPolicy?: { Name: string; MaximumRetryCount?: number }
    }
    Env?: string[]
    Labels?: Record<string, string>
  }): Promise<string> {
    const result = await this.request('POST', `/containers/create?name=${encodeURIComponent(options.name)}`, {
      Image: options.Image,
      ExposedPorts: options.ExposedPorts,
      HostConfig: options.HostConfig,
      Env: options.Env || [],
      Labels: options.Labels || {},
    })
    return result.Id
  }

  async startContainer(containerId: string): Promise<void> {
    await this.request('POST', `/containers/${containerId}/start`)
  }

  async stopContainer(containerId: string, timeout = 10): Promise<void> {
    await this.request('POST', `/containers/${containerId}/stop?t=${timeout}`)
  }

  async removeContainer(containerId: string, force = true): Promise<void> {
    await this.request('DELETE', `/containers/${containerId}?force=${force}&v=true`)
  }

  async pauseContainer(containerId: string): Promise<void> {
    await this.request('POST', `/containers/${containerId}/pause`)
  }

  async unpauseContainer(containerId: string): Promise<void> {
    await this.request('POST', `/containers/${containerId}/unpause`)
  }

  async inspectContainer(containerId: string): Promise<any> {
    return this.request('GET', `/containers/${containerId}/json`)
  }

  async getContainerLogs(containerId: string, tail = 100): Promise<string> {
    const result = await this.request('GET', `/containers/${containerId}/logs?stdout=true&stderr=true&tail=${tail}`)
    return typeof result === 'string' ? result : JSON.stringify(result)
  }

  async removeImage(imageName: string): Promise<void> {
    try {
      await this.request('DELETE', `/images/${encodeURIComponent(imageName)}?force=true`)
    } catch {
      // 忽略镜像不存在的错误
    }
  }

  async ensureNetwork(networkName: string): Promise<void> {
    try {
      await this.request('GET', `/networks/${networkName}`)
    } catch {
      await this.request('POST', '/networks/create', {
        Name: networkName,
        Driver: 'bridge',
      })
    }
  }
}

// ── Dockerfile 模板生成 ──────────────────────────────────────────────────────

function generateDockerfile(config: BuildConfig): string {
  const sdk = config.sdk.toUpperCase()
  const defaults = SDK_DEFAULTS[sdk] || SDK_DEFAULTS.CUSTOM
  const port = config.containerPort || defaults.port
  const entry = config.entryFile || defaults.entry

  // 用户自带 Dockerfile
  if (sdk === 'DOCKER') return ''

  // Python 类型（Gradio / Streamlit / Custom）
  if (sdk === 'GRADIO' || sdk === 'STREAMLIT' || sdk === 'CUSTOM') {
    const runCmd = sdk === 'STREAMLIT'
      ? `CMD ["streamlit", "run", "${entry}", "--server.port=${port}", "--server.address=0.0.0.0"]`
      : `CMD ["python", "${entry}"]`

    return `FROM ${defaults.baseImage}

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt 2>/dev/null || true

COPY . .

# 环境变量
ENV PYTHONUNBUFFERED=1
ENV PORT=${port}

EXPOSE ${port}

${runCmd}
`
  }

  // Node.js 类型
  if (config.runtimeVersion?.includes('node')) {
    return `FROM node:20-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --production 2>/dev/null || true

COPY . .

ENV PORT=${port}
EXPOSE ${port}

CMD ["node", "${entry}"]
`
  }

  return `FROM ${defaults.baseImage}
WORKDIR /app
COPY . .
EXPOSE ${port}
CMD ["python", "${entry}"]
`
}

// ── 辅助函数 ────────────────────────────────────────────────────────────────────

async function downloadAndExtract(url: string, destDir: string): Promise<void> {
  const response = await fetch(url)
  if (!response.ok || !response.body) {
    throw new Error(`下载代码包失败: HTTP ${response.status}`)
  }

  const archivePath = join(destDir, 'archive.tar.gz')
  const ws = createWriteStream(archivePath)
  // @ts-expect-error ReadableStream to Node stream
  await pipeline(response.body, ws)

  // 解压
  const { execSync } = await import('node:child_process')
  execSync(`tar -xzf "${archivePath}" -C "${destDir}" --strip-components=0`, { timeout: 60000 })
}

function createBuildContext(contextDir: string, dockerfile: string): string {
  // 如果有生成的 Dockerfile，写入上下文目录
  if (dockerfile) {
    writeFileSync(join(contextDir, 'Dockerfile'), dockerfile, 'utf8')
  }

  // 打包为 tar
  const tarPath = join(tmpdir(), `build-${crypto.randomBytes(8).toString('hex')}.tar`)
  const { execSync } = require('node:child_process')
  execSync(`tar -cf "${tarPath}" -C "${contextDir}" .`, { timeout: 60000 })
  return tarPath
}

function allocateHostPort(): number {
  const start = parseInt(process.env.IDEA_RUNTIME_PORT_RANGE_START || '10000', 10)
  const end = parseInt(process.env.IDEA_RUNTIME_PORT_RANGE_END || '20000', 10)
  // 随机分配端口（生产环境应使用端口注册表避免冲突）
  return start + Math.floor(Math.random() * (end - start))
}

// ── 容器管理服务（核心） ─────────────────────────────────────────────────────

export class IdeaRuntimeService {
  private app: FastifyInstance
  private baseUrl: string
  private docker: DockerClient
  private networkName: string

  constructor(app: FastifyInstance) {
    this.app = app
    this.baseUrl = process.env.IDEA_RUNTIME_BASE_URL || 'http://localhost'
    this.docker = new DockerClient()
    this.networkName = process.env.IDEA_RUNTIME_NETWORK || 'kapibala-ideas'
  }

  /**
   * 获取 SDK 默认配置
   */
  getDefaults(sdk: string) {
    return SDK_DEFAULTS[sdk.toUpperCase()] || SDK_DEFAULTS.CUSTOM
  }

  /**
   * 检查 Docker Engine 是否可用
   */
  async checkDockerAvailability(): Promise<boolean> {
    return this.docker.ping()
  }

  /**
   * 获取 Idea 的有效运行 URL
   */
  async getAppUrl(ideaId: string): Promise<{ url: string | null; mode: string; status: string }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: {
        appMode: true,
        externalUrl: true,
        containerUrl: true,
        status: true,
        buildStatus: true,
        embedUrl: true,
      }
    })
    if (!idea) return { url: null, mode: 'EXTERNAL', status: 'STOPPED' }

    const mode = idea.appMode || 'EXTERNAL'

    if (mode === 'EXTERNAL') {
      const url = idea.externalUrl || idea.embedUrl || null
      return { url, mode, status: url ? 'RUNNING' : 'STOPPED' }
    }

    // CONTAINER 模式：验证容器是否真正在运行
    if (idea.containerUrl) {
      return { url: idea.containerUrl, mode, status: idea.status || 'STOPPED' }
    }

    return { url: null, mode, status: 'STOPPED' }
  }

  /**
   * 触发构建流程
   * 完整逻辑：下载代码包 → 生成 Dockerfile → 构建镜像 → 启动容器 → 更新数据库
   */
  async triggerBuild(config: BuildConfig): Promise<BuildResult> {
    const { ideaId } = config

    // 检查 Docker 可用性
    const dockerAvailable = await this.docker.ping()
    if (!dockerAvailable) {
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: {
          buildStatus: 'FAILED',
          buildLogs: '[BUILD] ❌ Docker Engine 不可用，请检查 DOCKER_HOST 配置。',
          status: 'ERROR',
        }
      })
      return { success: false, logs: 'Docker Engine 不可用', error: 'DOCKER_UNAVAILABLE' }
    }

    // 确保 Docker 网络存在
    await this.docker.ensureNetwork(this.networkName)

    // 更新构建状态为 QUEUED
    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: {
        buildStatus: 'QUEUED',
        buildStartedAt: new Date(),
        buildLogs: '构建任务已加入队列...\n',
      }
    })

    const tempDir = join(tmpdir(), `idea-build-${ideaId}-${Date.now()}`)
    mkdirSync(tempDir, { recursive: true })

    try {
      // 更新为 BUILDING
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: { buildStatus: 'BUILDING' }
      })

      const logs: string[] = ['[BUILD] 开始构建...']

      // Step 1: 生成 Dockerfile
      const dockerfile = generateDockerfile(config)
      if (dockerfile) {
        logs.push('[BUILD] 已生成 Dockerfile')
      } else {
        logs.push('[BUILD] 使用用户提供的 Dockerfile')
      }

      // Step 2: 下载代码包
      logs.push(`[BUILD] 下载代码包: ${config.codeArchiveUrl}`)
      await downloadAndExtract(config.codeArchiveUrl, tempDir)
      logs.push('[BUILD] 代码包下载并解压完成')

      // Step 3: 创建构建上下文并构建 Docker 镜像
      const imageName = `kapibala-idea-${ideaId}`.toLowerCase().replace(/[^a-z0-9-]/g, '-')
      logs.push(`[BUILD] 构建镜像: ${imageName}`)

      const tarPath = createBuildContext(tempDir, dockerfile)
      await this.docker.buildImage(tarPath, imageName)
      logs.push('[BUILD] 镜像构建完成')

      // 清理 tar 文件
      try { rmSync(tarPath) } catch { /* ignore */ }

      // Step 4: 停止旧容器（如果存在）
      const existingIdea = await this.app.prisma.idea.findUnique({
        where: { id: ideaId },
        select: { containerId: true }
      })
      if (existingIdea?.containerId) {
        try {
          await this.docker.removeContainer(existingIdea.containerId)
          logs.push('[BUILD] 已移除旧容器')
        } catch { /* ignore */ }
      }

      // Step 5: 启动新容器
      const containerPort = config.containerPort || this.getDefaults(config.sdk).port
      const hostPort = allocateHostPort()
      const containerName = `idea-${ideaId}-${Date.now().toString(36)}`

      logs.push(`[BUILD] 启动容器: ${containerName}, 端口映射: ${hostPort}→${containerPort}`)

      const containerId = await this.docker.createContainer({
        Image: imageName,
        name: containerName,
        ExposedPorts: { [`${containerPort}/tcp`]: {} },
        HostConfig: {
          PortBindings: { [`${containerPort}/tcp`]: [{ HostPort: String(hostPort) }] },
          Memory: (config.containerMemory || 512) * 1024 * 1024,
          NanoCpus: (config.containerCpu || 1) * 1e9,
          NetworkMode: this.networkName,
          RestartPolicy: { Name: 'unless-stopped' },
        },
        Env: [
          `PORT=${containerPort}`,
          ...(config.containerEnv || []).map((e) => `${e.key}=${e.value}`),
        ],
        Labels: {
          'kapibala.idea.id': ideaId,
          'kapibala.managed': 'true',
        },
      })

      await this.docker.startContainer(containerId)
      logs.push(`[BUILD] 容器启动成功: ${containerId.slice(0, 12)}`)

      const containerUrl = `${this.baseUrl}:${hostPort}`
      logs.push(`[BUILD] 应用地址: ${containerUrl}`)
      logs.push('[BUILD] ✅ 构建完成')

      // 更新数据库
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: {
          buildStatus: 'SUCCESS',
          buildFinishedAt: new Date(),
          buildLogs: logs.join('\n'),
          containerId,
          containerUrl,
          containerPort: hostPort,
          status: 'RUNNING',
          lastDeployedAt: new Date(),
        }
      })

      return {
        success: true,
        containerId,
        containerUrl,
        logs: logs.join('\n'),
      }
    } catch (error: any) {
      const errorMsg = error?.message || '未知构建错误'
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: {
          buildStatus: 'FAILED',
          buildFinishedAt: new Date(),
          buildLogs: `[BUILD] ❌ 构建失败: ${errorMsg}`,
          status: 'ERROR',
        }
      })
      return { success: false, logs: `构建失败: ${errorMsg}`, error: errorMsg }
    } finally {
      // 清理临时目录
      try { rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  /**
   * 停止容器
   */
  async stopContainer(ideaId: string): Promise<{ success: boolean; message: string }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { containerId: true, appMode: true }
    })
    if (!idea) return { success: false, message: 'Idea 不存在' }
    if (idea.appMode !== 'CONTAINER') return { success: false, message: '当前为外部链接模式，无需停止' }
    if (!idea.containerId) return { success: false, message: '没有运行中的容器' }

    try {
      await this.docker.stopContainer(idea.containerId)
      await this.docker.removeContainer(idea.containerId)
    } catch (error: any) {
      // 容器可能已经停止或不存在，继续清理数据库
    }

    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: {
        status: 'STOPPED',
        containerId: null,
        containerUrl: null,
      }
    })

    return { success: true, message: '容器已停止并移除' }
  }

  /**
   * 重启容器（停止 + 重新构建）
   */
  async restartContainer(ideaId: string): Promise<BuildResult> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: {
        containerId: true,
        appMode: true,
        sdk: true,
        codeArchiveUrl: true,
        entryFile: true,
        runtimeVersion: true,
        containerPort: true,
        containerMemory: true,
        containerCpu: true,
        containerEnv: true,
      }
    })
    if (!idea) return { success: false, logs: 'Idea 不存在', error: 'NOT_FOUND' }
    if (idea.appMode !== 'CONTAINER') return { success: false, logs: '当前为外部链接模式', error: 'WRONG_MODE' }
    if (!idea.codeArchiveUrl) return { success: false, logs: '没有代码包，无法重启', error: 'NO_CODE' }

    // 先停止
    if (idea.containerId) {
      await this.stopContainer(ideaId)
    }

    // 重新构建
    return this.triggerBuild({
      ideaId,
      sdk: idea.sdk,
      codeArchiveUrl: idea.codeArchiveUrl,
      entryFile: idea.entryFile || undefined,
      runtimeVersion: idea.runtimeVersion || undefined,
      containerPort: idea.containerPort || undefined,
      containerMemory: idea.containerMemory || undefined,
      containerCpu: idea.containerCpu || undefined,
      containerEnv: (idea.containerEnv as any) || undefined,
    })
  }

  /**
   * 暂停容器（保留容器但暂停执行）
   */
  async pauseContainer(ideaId: string): Promise<{ success: boolean; message: string }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { containerId: true, appMode: true }
    })
    if (!idea) return { success: false, message: 'Idea 不存在' }
    if (idea.appMode !== 'CONTAINER') return { success: false, message: '当前为外部链接模式' }
    if (!idea.containerId) return { success: false, message: '没有运行中的容器' }

    await this.docker.pauseContainer(idea.containerId)

    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: { status: 'PAUSED' }
    })

    return { success: true, message: '容器已暂停' }
  }

  /**
   * 恢复暂停的容器
   */
  async resumeContainer(ideaId: string): Promise<{ success: boolean; message: string }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { containerId: true, appMode: true, status: true }
    })
    if (!idea) return { success: false, message: 'Idea 不存在' }
    if (idea.appMode !== 'CONTAINER') return { success: false, message: '当前为外部链接模式' }
    if (!idea.containerId) return { success: false, message: '没有容器可恢复' }
    if (idea.status !== 'PAUSED') return { success: false, message: '容器未处于暂停状态' }

    await this.docker.unpauseContainer(idea.containerId)

    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: { status: 'RUNNING' }
    })

    return { success: true, message: '容器已恢复运行' }
  }

  /**
   * 获取构建日志
   */
  async getBuildLogs(ideaId: string): Promise<{ logs: string; buildStatus: string }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { buildLogs: true, buildStatus: true }
    })
    return {
      logs: idea?.buildLogs || '暂无构建日志',
      buildStatus: idea?.buildStatus || 'IDLE'
    }
  }

  /**
   * 获取容器运行时日志
   */
  async getContainerLogs(ideaId: string, tail = 100): Promise<string> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { containerId: true }
    })
    if (!idea?.containerId) return '没有运行中的容器'

    try {
      return await this.docker.getContainerLogs(idea.containerId, tail)
    } catch {
      return '获取容器日志失败'
    }
  }

  /**
   * 获取容器运行状态
   */
  async getContainerStatus(ideaId: string): Promise<{
    mode: string
    status: string
    buildStatus: string
    url: string | null
    containerId: string | null
    memory: number | null
    cpu: number | null
    port: number | null
    lastDeployed: string | null
  }> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: {
        appMode: true,
        status: true,
        buildStatus: true,
        externalUrl: true,
        containerUrl: true,
        embedUrl: true,
        containerId: true,
        containerMemory: true,
        containerCpu: true,
        containerPort: true,
        lastDeployedAt: true,
      }
    })
    if (!idea) {
      return { mode: 'EXTERNAL', status: 'STOPPED', buildStatus: 'IDLE', url: null, containerId: null, memory: null, cpu: null, port: null, lastDeployed: null }
    }

    const mode = idea.appMode || 'EXTERNAL'
    const url = mode === 'EXTERNAL'
      ? (idea.externalUrl || idea.embedUrl || null)
      : (idea.containerUrl || null)

    // 对于 CONTAINER 模式，验证容器实际状态
    let actualStatus = idea.status || 'STOPPED'
    if (mode === 'CONTAINER' && idea.containerId) {
      try {
        const inspect = await this.docker.inspectContainer(idea.containerId)
        const state = inspect?.State
        if (state?.Running) actualStatus = 'RUNNING'
        else if (state?.Paused) actualStatus = 'PAUSED'
        else actualStatus = 'STOPPED'
      } catch {
        // 容器不存在，标记为 STOPPED
        actualStatus = 'STOPPED'
      }
    }

    return {
      mode,
      status: actualStatus,
      buildStatus: idea.buildStatus || 'IDLE',
      url,
      containerId: idea.containerId || null,
      memory: idea.containerMemory || null,
      cpu: idea.containerCpu || null,
      port: idea.containerPort || null,
      lastDeployed: idea.lastDeployedAt?.toISOString() || null,
    }
  }

  /**
   * 清理指定 Idea 的所有容器和镜像资源
   */
  async cleanup(ideaId: string): Promise<void> {
    const idea = await this.app.prisma.idea.findUnique({
      where: { id: ideaId },
      select: { containerId: true }
    })

    if (idea?.containerId) {
      try { await this.docker.removeContainer(idea.containerId) } catch { /* ignore */ }
    }

    const imageName = `kapibala-idea-${ideaId}`.toLowerCase().replace(/[^a-z0-9-]/g, '-')
    await this.docker.removeImage(imageName)

    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: {
        containerId: null,
        containerUrl: null,
        status: 'STOPPED',
      }
    })
  }
}

// ── 工厂函数 ─────────────────────────────────────────────────────────────────

let _instance: IdeaRuntimeService | null = null

export function getIdeaRuntime(app: FastifyInstance): IdeaRuntimeService {
  if (!_instance) {
    _instance = new IdeaRuntimeService(app)
  }
  return _instance
}
