#!/usr/bin/env bash
# ============================================================
# kapibala — 一键部署脚本
# 使用方法：
#   首次部署：bash scripts/deploy.sh
#   更新部署：bash scripts/deploy.sh --update
#   仅重建前端：bash scripts/deploy.sh --frontend-only
#   强制重新seed：FORCE_SEED=true bash scripts/deploy.sh
# ============================================================
set -euo pipefail

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

# ── 参数解析 ──────────────────────────────────────────────
UPDATE_ONLY=false
FRONTEND_ONLY=false
SKIP_BUILD=false

for arg in "$@"; do
  case $arg in
    --update)        UPDATE_ONLY=true ;;
    --frontend-only) FRONTEND_ONLY=true ;;
    --skip-build)    SKIP_BUILD=true ;;
    --help|-h)
      echo "Usage: $0 [--update] [--frontend-only] [--skip-build]"
      echo "       FORCE_SEED=true $0  # 强制重新执行 seed"
      exit 0
      ;;
  esac
done

# ── 环境检查 ──────────────────────────────────────────────
log_info "检查部署环境..."

if ! command -v docker &>/dev/null; then
  log_error "Docker 未安装，请先安装 Docker"
  exit 1
fi

if ! docker compose version &>/dev/null; then
  log_error "Docker Compose v2 未安装，请升级 Docker"
  exit 1
fi

# 检查 .env 文件
if [ ! -f ".env" ]; then
  if [ -f ".env.example" ]; then
    log_warn ".env 文件不存在，正在从 .env.example 创建..."
    cp .env.example .env
    log_warn "请编辑 .env 文件，填写所有必填配置项后重新运行此脚本"
    log_warn "特别注意：JWT_SECRET、JWT_REFRESH_SECRET、POSTGRES_PASSWORD 必须修改为强密码！"
    exit 1
  else
    log_error ".env 文件不存在，请创建并配置环境变量"
    exit 1
  fi
fi

# 检查关键配置
source .env 2>/dev/null || true

if [ "${JWT_SECRET:-}" = "CHANGE_ME_JWT_SECRET_MINIMUM_64_CHARS_RANDOM_STRING_HERE_PLEASE" ]; then
  log_error "JWT_SECRET 未修改！请在 .env 中设置强密码"
  log_info "生成方法：openssl rand -hex 64"
  exit 1
fi

if [ "${POSTGRES_PASSWORD:-}" = "CHANGE_ME_STRONG_PASSWORD_32CHARS" ]; then
  log_error "POSTGRES_PASSWORD 未修改！请在 .env 中设置强密码"
  exit 1
fi

log_ok "环境检查通过"

# ── 拉取最新代码 ──────────────────────────────────────────
if [ "$UPDATE_ONLY" = true ]; then
  log_info "拉取最新代码..."
  git pull origin "$(git branch --show-current)" || log_warn "Git pull 失败，继续使用当前代码"
fi

# ── 构建镜像 ──────────────────────────────────────────────
if [ "$SKIP_BUILD" = false ]; then
  if [ "$FRONTEND_ONLY" = true ]; then
    log_info "重建前端镜像..."
    docker compose build --no-cache frontend
  else
    log_info "构建所有镜像（这可能需要几分钟）..."
    docker compose build --parallel
  fi
  log_ok "镜像构建完成"
fi

# ── 启动数据库服务 ────────────────────────────────────────
log_info "启动数据库服务..."
docker compose up -d postgres redis pgbouncer

log_info "等待数据库就绪..."
TIMEOUT=60
ELAPSED=0
until docker compose exec -T postgres pg_isready -U kapibala -d kapibala &>/dev/null; do
  if [ $ELAPSED -ge $TIMEOUT ]; then
    log_error "数据库启动超时（${TIMEOUT}s）"
    docker compose logs postgres
    exit 1
  fi
  sleep 2
  ELAPSED=$((ELAPSED + 2))
done
log_ok "数据库就绪"

# ── 执行数据库迁移 ────────────────────────────────────────
log_info "执行数据库迁移..."
docker compose run --rm migrate
log_ok "数据库迁移完成"

# ── 初始化种子数据（含 admin 账号）──────────────────────────
# 首次部署（.seeded 标记文件不存在）或 FORCE_SEED=true 时执行
if [ "${FORCE_SEED:-false}" = true ] || [ ! -f ".seeded" ]; then
  log_info "初始化种子数据（admin 账号 + 示例内容）..."
  if docker compose run --rm \
      -e DATABASE_URL="${DATABASE_URL:-postgresql://kapibala:${POSTGRES_PASSWORD}@pgbouncer:5432/kapibala}" \
      api sh -c "cd /app && npx tsx prisma/seed.ts"; then
    touch .seeded
    log_ok "种子数据初始化完成"
    log_ok "  超级管理员账号：admin / admin"
    log_ok "  官方账号：kapibala / kapibala123"
    log_warn "  ⚠ 生产环境请及时修改 admin 密码！"
  else
    log_warn "Seed 执行失败，可手动执行："
    log_warn "  docker compose exec api npx tsx prisma/seed.ts"
  fi
else
  log_info "种子数据已初始化，跳过（使用 FORCE_SEED=true 强制重新执行）"
fi

# ── 启动所有服务 ──────────────────────────────────────────
if [ "$FRONTEND_ONLY" = true ]; then
  log_info "重启前端服务..."
  docker compose up -d --no-deps frontend nginx
else
  log_info "启动所有服务..."
  docker compose up -d --remove-orphans
fi

# ── 等待服务健康 ──────────────────────────────────────────
log_info "等待服务健康检查..."
TIMEOUT=120
ELAPSED=0

wait_healthy() {
  local service=$1
  until [ "$(docker compose ps -q "$service" | xargs docker inspect --format='{{.State.Health.Status}}' 2>/dev/null)" = "healthy" ]; do
    if [ $ELAPSED -ge $TIMEOUT ]; then
      log_warn "服务 $service 健康检查超时，请手动检查"
      docker compose logs --tail=20 "$service"
      return 1
    fi
    sleep 3
    ELAPSED=$((ELAPSED + 3))
  done
  log_ok "服务 $service 健康"
}

wait_healthy api || true
wait_healthy frontend || true
wait_healthy nginx || true

# ── 输出部署结果 ──────────────────────────────────────────
echo ""
echo -e "${GREEN}============================================================${NC}"
echo -e "${GREEN}  kapibala 部署成功！${NC}"
echo -e "${GREEN}============================================================${NC}"
echo ""
log_info "服务状态："
docker compose ps
echo ""
log_info "访问地址："
APP_URL="${APP_PUBLIC_URL:-http://localhost}"
echo -e "  前端：${BLUE}${APP_URL}${NC}"
echo -e "  API：${BLUE}${APP_URL}/api${NC}"
echo -e "  API 文档：${BLUE}${APP_URL}/api/docs${NC}（仅开发环境）"
echo ""
log_info "查看日志：docker compose logs -f [service_name]"
log_info "停止服务：docker compose down"
log_info "查看状态：docker compose ps"
