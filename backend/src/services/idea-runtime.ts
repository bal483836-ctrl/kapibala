/**
 * Idea App Runtime Service
 * ─────────────────────────────────────────────────────────────────────────────
 * 管理 Idea 应用的构建、部署、启动、停止、重启等生命周期。
 *
 * 两种运行模式：
 * 1. EXTERNAL — 用户自行部署，填写外部 URL，平台仅做 iframe 嵌入
 * 2. CONTAINER — 平台容器化运行：接收代码包 → 构建 Docker 镜像 → 启动容器 → 反向代理
 *
 * 当前实现：
 * - EXTERNAL 模式已完全可用
 * - CONTAINER 模式逻辑完整，Docker 调度部分为占位实现（TODO 标记），
 *   等服务器就绪后替换为真实 Docker API 调用即可
 */

import type { FastifyInstance } from 'fastify'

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

// ── Dockerfile 模板生成 ──────────────────────────────────────────────────────

function generateDockerfile(config: BuildConfig): string {
  const sdk = config.sdk.toUpperCase()
  const defaults = SDK_DEFAULTS[sdk] || SDK_DEFAULTS.CUSTOM
  const entry = config.entryFile || defaults.entry
  const port = config.containerPort || defaults.port

  if (sdk === 'DOCKER') {
    // 用户自带 Dockerfile，直接使用
    return '' // 不需要生成
  }

  if (sdk === 'STATIC') {
    return `FROM nginx:alpine
COPY . /usr/share/nginx/html
EXPOSE ${port}
CMD ["nginx", "-g", "daemon off;"]
`
  }

  if (sdk === 'GRADIO' || sdk === 'STREAMLIT' || sdk === 'CUSTOM') {
    const installCmd = sdk === 'STREAMLIT'
      ? 'pip install --no-cache-dir streamlit'
      : sdk === 'GRADIO'
        ? 'pip install --no-cache-dir gradio'
        : ''

    const runCmd = sdk === 'STREAMLIT'
      ? `CMD ["streamlit", "run", "${entry}", "--server.port=${port}", "--server.address=0.0.0.0"]`
      : `CMD ["python", "${entry}"]`

    return `FROM ${defaults.baseImage}

WORKDIR /app

# 安装依赖
COPY requirements.txt* ./
RUN pip install --no-cache-dir -r requirements.txt 2>/dev/null || true
${installCmd ? `RUN ${installCmd}` : ''}

# 复制代码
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

// ── 容器管理服务（核心） ─────────────────────────────────────────────────────

export class IdeaRuntimeService {
  private app: FastifyInstance
  private baseUrl: string // 平台基础域名，用于生成容器访问 URL

  constructor(app: FastifyInstance) {
    this.app = app
    this.baseUrl = process.env.IDEA_RUNTIME_BASE_URL || 'http://localhost'
  }

  /**
   * 获取 SDK 默认配置
   */
  getDefaults(sdk: string) {
    return SDK_DEFAULTS[sdk.toUpperCase()] || SDK_DEFAULTS.CUSTOM
  }

  /**
   * 获取 Idea 的有效运行 URL
   * 根据 appMode 返回对应的 URL：
   * - EXTERNAL → externalUrl
   * - CONTAINER → containerUrl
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
      // 优先使用新的 externalUrl 字段，兼容旧的 embedUrl
      const url = idea.externalUrl || idea.embedUrl || null
      return { url, mode, status: url ? 'RUNNING' : 'STOPPED' }
    }

    // CONTAINER 模式
    return {
      url: idea.containerUrl || null,
      mode,
      status: idea.status || 'STOPPED'
    }
  }

  /**
   * 触发构建流程
   * 完整逻辑：下载代码包 → 生成 Dockerfile → 构建镜像 → 启动容器 → 更新数据库
   */
  async triggerBuild(config: BuildConfig): Promise<BuildResult> {
    const { ideaId } = config

    // 更新构建状态为 QUEUED
    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: {
        buildStatus: 'QUEUED',
        buildStartedAt: new Date(),
        buildLogs: '构建任务已加入队列...\n',
      }
    })

    try {
      // 更新为 BUILDING
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: { buildStatus: 'BUILDING' }
      })

      // Step 1: 生成 Dockerfile
      const dockerfile = generateDockerfile(config)
      const logs: string[] = ['[BUILD] 开始构建...']

      if (dockerfile) {
        logs.push('[BUILD] 已生成 Dockerfile')
      } else {
        logs.push('[BUILD] 使用用户提供的 Dockerfile')
      }

      // Step 2: 下载代码包
      logs.push(`[BUILD] 下载代码包: ${config.codeArchiveUrl}`)
      // TODO: 实际实现 — 从 S3 下载代码压缩包到本地临时目录
      // const tempDir = await downloadAndExtract(config.codeArchiveUrl)

      // Step 3: 构建 Docker 镜像
      const imageName = `kapibala-idea-${ideaId}`.toLowerCase()
      logs.push(`[BUILD] 构建镜像: ${imageName}`)
      // TODO: 实际实现 — 调用 Docker API 构建镜像
      // const imageId = await this.dockerBuild(tempDir, imageName, dockerfile)

      // Step 4: 启动容器
      const port = config.containerPort || this.getDefaults(config.sdk).port
      logs.push(`[BUILD] 启动容器, 端口: ${port}`)
      // TODO: 实际实现 — 调用 Docker API 启动容器
      // const container = await this.dockerRun(imageName, port, config)

      // ─── 占位实现：模拟构建成功 ───
      const mockContainerId = `mock_${ideaId}_${Date.now()}`
      const mockContainerUrl = `${this.baseUrl}/spaces/${ideaId}`

      logs.push(`[BUILD] 容器启动成功: ${mockContainerId}`)
      logs.push(`[BUILD] 应用地址: ${mockContainerUrl}`)
      logs.push('[BUILD] ✅ 构建完成')

      // 更新数据库
      await this.app.prisma.idea.update({
        where: { id: ideaId },
        data: {
          buildStatus: 'SUCCESS',
          buildFinishedAt: new Date(),
          buildLogs: logs.join('\n'),
          containerId: mockContainerId,
          containerUrl: mockContainerUrl,
          containerPort: port,
          status: 'RUNNING',
          lastDeployedAt: new Date(),
        }
      })

      return {
        success: true,
        containerId: mockContainerId,
        containerUrl: mockContainerUrl,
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

    // TODO: 实际实现 — 调用 Docker API 停止容器
    // await this.dockerStop(idea.containerId)

    await this.app.prisma.idea.update({
      where: { id: ideaId },
      data: {
        status: 'STOPPED',
        containerId: null,
        containerUrl: null,
      }
    })

    return { success: true, message: '容器已停止' }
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

    // TODO: 实际实现 — 调用 Docker API 暂停容器
    // await this.dockerPause(idea.containerId)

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

    // TODO: 实际实现 — 调用 Docker API 恢复容器
    // await this.dockerUnpause(idea.containerId)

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

    return {
      mode,
      status: idea.status || 'STOPPED',
      buildStatus: idea.buildStatus || 'IDLE',
      url,
      containerId: idea.containerId || null,
      memory: idea.containerMemory || null,
      cpu: idea.containerCpu || null,
      port: idea.containerPort || null,
      lastDeployed: idea.lastDeployedAt?.toISOString() || null,
    }
  }

  // ─── Docker API 占位方法（TODO: 替换为真实实现）───────────────────────────────

  /**
   * TODO: 构建 Docker 镜像
   * 实际实现时替换为 dockerode 或 Docker CLI 调用
   */
  // private async dockerBuild(contextDir: string, imageName: string, dockerfile: string): Promise<string> {
  //   // const Docker = require('dockerode')
  //   // const docker = new Docker()
  //   // const stream = await docker.buildImage({ context: contextDir, src: ['Dockerfile', '.'] }, { t: imageName })
  //   // return imageId
  // }

  /**
   * TODO: 启动 Docker 容器
   */
  // private async dockerRun(imageName: string, port: number, config: BuildConfig): Promise<ContainerInfo> {
  //   // const docker = new Docker()
  //   // const container = await docker.createContainer({
  //   //   Image: imageName,
  //   //   ExposedPorts: { [`${port}/tcp`]: {} },
  //   //   HostConfig: {
  //   //     PortBindings: { [`${port}/tcp`]: [{ HostPort: '0' }] },
  //   //     Memory: (config.containerMemory || 512) * 1024 * 1024,
  //   //     NanoCpus: (config.containerCpu || 1) * 1e9,
  //   //     NetworkMode: 'idea-network',
  //   //   },
  //   //   Env: (config.containerEnv || []).map(e => `${e.key}=${e.value}`),
  //   // })
  //   // await container.start()
  //   // return { containerId: container.id, containerUrl, status: 'running', port }
  // }

  /**
   * TODO: 停止 Docker 容器
   */
  // private async dockerStop(containerId: string): Promise<void> {
  //   // const docker = new Docker()
  //   // const container = docker.getContainer(containerId)
  //   // await container.stop()
  //   // await container.remove()
  // }

  /**
   * TODO: 暂停 Docker 容器
   */
  // private async dockerPause(containerId: string): Promise<void> {
  //   // const docker = new Docker()
  //   // const container = docker.getContainer(containerId)
  //   // await container.pause()
  // }

  /**
   * TODO: 恢复 Docker 容器
   */
  // private async dockerUnpause(containerId: string): Promise<void> {
  //   // const docker = new Docker()
  //   // const container = docker.getContainer(containerId)
  //   // await container.unpause()
  // }
}

// ── 工厂函数 ─────────────────────────────────────────────────────────────────

let _instance: IdeaRuntimeService | null = null

export function getIdeaRuntime(app: FastifyInstance): IdeaRuntimeService {
  if (!_instance) {
    _instance = new IdeaRuntimeService(app)
  }
  return _instance
}
