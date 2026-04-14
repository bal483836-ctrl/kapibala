#!/usr/bin/env bash
# ============================================================
# kapibala — Let's Encrypt SSL 证书申请脚本
# 使用方法：bash scripts/ssl-init.sh your-domain.com your@email.com
# ============================================================
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

DOMAIN="${1:-}"
EMAIL="${2:-}"

if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
  echo "Usage: $0 <domain> <email>"
  echo "Example: $0 kapibala.com admin@kapibala.com"
  exit 1
fi

log_info "为域名 ${DOMAIN} 申请 SSL 证书..."

# ── 确保 Nginx 运行（用于 ACME challenge）────────────────
log_info "启动 Nginx（用于 ACME challenge）..."
docker compose up -d nginx

sleep 3

# ── 申请证书 ──────────────────────────────────────────────
log_info "通过 Certbot 申请证书..."
docker compose run --rm certbot certonly \
  --webroot \
  --webroot-path=/var/www/certbot \
  --email "$EMAIL" \
  --agree-tos \
  --no-eff-email \
  -d "$DOMAIN" \
  -d "www.${DOMAIN}"

# ── 复制证书到 Nginx 挂载目录 ─────────────────────────────
CERT_DIR="./infra/certbot/conf/live/${DOMAIN}"
SSL_DIR="./infra/certbot/conf"

if [ -d "$CERT_DIR" ]; then
  log_ok "证书申请成功！"
  log_info "证书位置：${CERT_DIR}"
  
  # 创建符号链接供 Nginx 使用
  mkdir -p ./infra/nginx/ssl
  ln -sf "${CERT_DIR}/fullchain.pem" ./infra/nginx/ssl/fullchain.pem 2>/dev/null || true
  ln -sf "${CERT_DIR}/privkey.pem"   ./infra/nginx/ssl/privkey.pem   2>/dev/null || true
  
  log_info "正在切换到 HTTPS 配置..."
  
  # 替换 nginx.conf 为 SSL 版本
  if [ -f "./infra/nginx/nginx.ssl.conf" ]; then
    # 更新域名
    sed -i "s/REPLACE_WITH_YOUR_DOMAIN/${DOMAIN}/g" ./infra/nginx/nginx.ssl.conf
    cp ./infra/nginx/nginx.ssl.conf ./infra/nginx/nginx.conf
    log_ok "已切换到 HTTPS 配置"
  fi
  
  # 重载 Nginx
  docker compose exec nginx nginx -s reload
  log_ok "Nginx 已重载，HTTPS 已启用"
  
  # 设置自动续期 cron
  log_info "设置证书自动续期..."
  CRON_JOB="0 3 * * * cd $(pwd) && docker compose run --rm certbot renew --quiet && docker compose exec nginx nginx -s reload"
  (crontab -l 2>/dev/null; echo "$CRON_JOB") | sort -u | crontab -
  log_ok "自动续期已设置（每天凌晨3点检查）"
  
  echo ""
  echo -e "${GREEN}============================================================${NC}"
  echo -e "${GREEN}  SSL 证书配置完成！${NC}"
  echo -e "${GREEN}============================================================${NC}"
  echo ""
  log_info "访问地址：https://${DOMAIN}"
  log_info "证书有效期：90天（自动续期已配置）"
else
  log_error "证书申请失败，请检查："
  log_error "1. 域名 ${DOMAIN} 是否已解析到此服务器 IP"
  log_error "2. 80 端口是否对外开放"
  log_error "3. 防火墙是否允许 HTTP 访问"
  exit 1
fi
