# syntax=docker/dockerfile:1.6
# ============================================================
# Stage 1: Build
# ============================================================
FROM node:20-alpine AS builder

WORKDIR /app

# 仅复制 package 文件，利用 Docker 层缓存
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund --prefer-offline

# 复制源码
COPY . .

# 构建参数（由 docker-compose 传入）
ARG VITE_API_BASE=/api
ARG VITE_WS_BASE=/api
ARG VITE_APP_TITLE=kapibala 社区
ARG VITE_ENABLE_WEBGPU=true
ARG VITE_CDN_URL=

ENV VITE_API_BASE=$VITE_API_BASE \
    VITE_WS_BASE=$VITE_WS_BASE \
    VITE_APP_TITLE=$VITE_APP_TITLE \
    VITE_ENABLE_WEBGPU=$VITE_ENABLE_WEBGPU \
    VITE_CDN_URL=$VITE_CDN_URL

RUN npm run build

# ============================================================
# Stage 2: Nginx Runtime
# ============================================================
FROM nginx:1.27-alpine AS runtime

# 安装 curl 用于健康检查
RUN apk add --no-cache curl

# 复制构建产物
COPY --from=builder /app/dist /usr/share/nginx/html

# 复制 Nginx 配置（SPA 路由支持）
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

# 健康检查文件
RUN echo "ok" > /usr/share/nginx/html/health.txt

# 健康检查
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost/health.txt || exit 1

CMD ["nginx", "-g", "daemon off;"]
