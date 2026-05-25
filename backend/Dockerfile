# syntax=docker/dockerfile:1.6
# ============================================================
# Stage 1: Dependencies（仅安装生产依赖，利用层缓存）
# ============================================================
FROM node:20-alpine AS deps

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund --prefer-offline

# ============================================================
# Stage 2: Builder（编译 TypeScript + 生成 Prisma Client）
# ============================================================
FROM node:20-alpine AS builder

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

# 复制依赖
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# 生成 Prisma Client 并编译 TypeScript
RUN npx prisma generate && npm run build

# ============================================================
# Stage 3: Runtime（最小化镜像）
# ============================================================
FROM node:20-alpine AS runtime

# 安装运行时必要工具（含 ffmpeg 用于视频转码）
RUN apk add --no-cache \
    openssl \
    libc6-compat \
    tini \
    curl \
    dumb-init \
    ffmpeg

WORKDIR /app

# 设置生产环境变量
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000

# 复制必要文件
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma

# 创建上传目录，使用非 root 用户
RUN mkdir -p /app/uploads /app/logs && \
    chown -R node:node /app

USER node

EXPOSE 4000

# 健康检查（调用 /health 端点）
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -f http://localhost:${PORT:-4000}/health || exit 1

# 使用 tini 作为 PID 1，正确处理信号
ENTRYPOINT ["/sbin/tini", "--"]

# 默认启动集群模式（多核利用）
# 可通过 docker-compose command 覆盖为 worker 模式
CMD ["node", "--enable-source-maps", "dist/cluster.js"]
