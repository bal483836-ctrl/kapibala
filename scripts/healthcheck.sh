#!/usr/bin/env bash
# ============================================================
# kapibala — 服务健康检查脚本
# 使用方法：bash scripts/healthcheck.sh
# ============================================================
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m'

PASS=0
FAIL=0

check() {
  local name=$1
  local cmd=$2
  if eval "$cmd" &>/dev/null; then
    echo -e "  ${GREEN}✓${NC} ${name}"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}✗${NC} ${name}"
    FAIL=$((FAIL + 1))
  fi
}

echo -e "\n${BLUE}kapibala 服务健康检查${NC}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

echo -e "\n${BLUE}容器状态：${NC}"
docker compose ps --format "table {{.Name}}\t{{.Status}}\t{{.Ports}}" 2>/dev/null || true

echo -e "\n${BLUE}服务健康检查：${NC}"
check "PostgreSQL 连接" "docker compose exec -T postgres pg_isready -U kapibala -d kapibala"
check "Redis 连接" "docker compose exec -T redis redis-cli ping"
check "PgBouncer 连接" "docker compose exec -T pgbouncer pg_isready -h 127.0.0.1 -p 6432 -U kapibala -d kapibala"
check "API 健康端点" "curl -sf http://localhost/api/health"
check "前端健康端点" "curl -sf http://localhost/health.txt"
check "Nginx 配置" "docker compose exec -T nginx nginx -t"

echo -e "\n${BLUE}资源使用情况：${NC}"
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" 2>/dev/null || true

echo -e "\n${BLUE}磁盘使用情况：${NC}"
docker system df 2>/dev/null || true

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if [ $FAIL -eq 0 ]; then
  echo -e "${GREEN}所有检查通过（${PASS}/${PASS}）${NC}"
else
  echo -e "${RED}检查失败：${FAIL} 项，通过：${PASS} 项${NC}"
  exit 1
fi
