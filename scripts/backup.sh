#!/usr/bin/env bash
# ============================================================
# kapibala — 数据库备份脚本
# 使用方法：
#   手动备份：bash scripts/backup.sh
#   定时备份：crontab -e 添加 "0 2 * * * /path/to/backup.sh"
# ============================================================
set -euo pipefail

# 颜色输出
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log_info()  { echo -e "[$(date '+%Y-%m-%d %H:%M:%S')] [INFO]  $*"; }
log_ok()    { echo -e "[$(date '+%Y-%m-%d %H:%M:%S')] ${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "[$(date '+%Y-%m-%d %H:%M:%S')] ${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "[$(date '+%Y-%m-%d %H:%M:%S')] ${RED}[ERROR]${NC} $*"; }

# ── 配置 ──────────────────────────────────────────────────
BACKUP_DIR="${BACKUP_DIR:-/var/backups/kapibala}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
DB_NAME="kapibala"
DB_USER="kapibala"
TIMESTAMP=$(date '+%Y%m%d_%H%M%S')
BACKUP_FILE="${BACKUP_DIR}/kapibala_${TIMESTAMP}.sql.gz"

# S3 备份配置（可选）
S3_BUCKET="${BACKUP_S3_BUCKET:-}"
S3_PREFIX="${BACKUP_S3_PREFIX:-kapibala/backups}"

# ── 创建备份目录 ──────────────────────────────────────────
mkdir -p "$BACKUP_DIR"

# ── 执行备份 ──────────────────────────────────────────────
log_info "开始备份数据库 ${DB_NAME}..."

# 检查 postgres 容器是否运行
if ! docker compose ps postgres | grep -q "running\|Up"; then
  log_error "PostgreSQL 容器未运行"
  exit 1
fi

# 执行 pg_dump 并压缩
docker compose exec -T postgres pg_dump \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  --no-password \
  --format=custom \
  --compress=9 \
  --verbose \
  2>/dev/null | gzip > "$BACKUP_FILE"

BACKUP_SIZE=$(du -sh "$BACKUP_FILE" | cut -f1)
log_ok "备份完成：${BACKUP_FILE}（${BACKUP_SIZE}）"

# ── 上传到 S3（可选）─────────────────────────────────────
if [ -n "$S3_BUCKET" ]; then
  if command -v aws &>/dev/null; then
    log_info "上传备份到 S3：s3://${S3_BUCKET}/${S3_PREFIX}/"
    aws s3 cp "$BACKUP_FILE" "s3://${S3_BUCKET}/${S3_PREFIX}/$(basename "$BACKUP_FILE")" \
      --storage-class STANDARD_IA
    log_ok "S3 上传完成"
  else
    log_warn "AWS CLI 未安装，跳过 S3 上传"
  fi
fi

# ── 清理旧备份 ────────────────────────────────────────────
log_info "清理 ${RETENTION_DAYS} 天前的旧备份..."
find "$BACKUP_DIR" -name "kapibala_*.sql.gz" -mtime "+${RETENTION_DAYS}" -delete
REMAINING=$(find "$BACKUP_DIR" -name "kapibala_*.sql.gz" | wc -l)
log_ok "清理完成，当前保留 ${REMAINING} 个备份"

# ── 备份 Redis（可选）────────────────────────────────────
REDIS_BACKUP_FILE="${BACKUP_DIR}/redis_${TIMESTAMP}.rdb.gz"
if docker compose ps redis | grep -q "running\|Up"; then
  log_info "备份 Redis 数据..."
  docker compose exec -T redis redis-cli BGSAVE
  sleep 2
  docker compose cp redis:/data/dump.rdb - | gzip > "$REDIS_BACKUP_FILE"
  log_ok "Redis 备份完成：${REDIS_BACKUP_FILE}"
fi

log_info "备份任务完成"
