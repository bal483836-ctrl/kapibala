# kapibala 部署文档

> 本文档描述如何将 kapibala 部署到生产服务器，支持 1000 并发用户。

---

## 目录

- [系统要求](#系统要求)
- [架构概览](#架构概览)
- [快速部署](#快速部署)
- [详细配置](#详细配置)
- [SSL 证书配置](#ssl-证书配置)
- [水平扩展](#水平扩展)
- [监控与日志](#监控与日志)
- [数据库备份与恢复](#数据库备份与恢复)
- [常见问题](#常见问题)
- [安全加固](#安全加固)

---

## 系统要求

### 最低配置（500 并发用户）

| 资源 | 要求 |
|------|------|
| CPU | 4 核 |
| 内存 | 8 GB |
| 磁盘 | 50 GB SSD |
| 网络 | 10 Mbps 带宽 |
| OS | Ubuntu 22.04 LTS / Debian 12 |

### 推荐配置（1000 并发用户）

| 资源 | 要求 |
|------|------|
| CPU | 8 核 |
| 内存 | 16 GB |
| 磁盘 | 100 GB SSD |
| 网络 | 50 Mbps 带宽 |
| OS | Ubuntu 22.04 LTS |

### 软件依赖

- Docker Engine 24.0+
- Docker Compose v2.20+
- Git 2.30+
- openssl（用于生成密钥）

---

## 架构概览

```
Internet
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│  Nginx (80/443)  — 反向代理 + SSL + 限流 + 静态资源     │
└──────────────────────┬──────────────────────────────────┘
                       │
          ┌────────────┴────────────┐
          ▼                         ▼
  ┌──────────────┐         ┌──────────────────┐
  │  Frontend    │         │  API (×2 副本)   │
  │  (Nginx SPA) │         │  Fastify Cluster │
  └──────────────┘         └────────┬─────────┘
                                    │
                    ┌───────────────┼───────────────┐
                    ▼               ▼               ▼
             ┌──────────┐   ┌──────────┐   ┌──────────┐
             │PgBouncer │   │  Redis   │   │  Worker  │
             │(连接池)  │   │(缓存/队列│   │(BullMQ)  │
             └────┬─────┘   └──────────┘   └──────────┘
                  │
                  ▼
           ┌──────────────┐
           │  PostgreSQL  │
           │  (主数据库)  │
           └──────────────┘
```

---

## 快速部署

### 第一步：克隆代码

```bash
git clone https://github.com/your-org/kapibala.git
cd kapibala
```

### 第二步：配置环境变量

```bash
# 复制环境变量模板
cp .env.example .env

# 生成强密钥
echo "JWT_SECRET=$(openssl rand -hex 64)" >> .env
echo "JWT_REFRESH_SECRET=$(openssl rand -hex 64)" >> .env

# 编辑配置文件
nano .env
```

**必须修改的配置项：**

```bash
# 应用地址（改为你的域名）
APP_PUBLIC_URL=https://your-domain.com
API_PUBLIC_URL=https://your-domain.com/api
CORS_ORIGIN=https://your-domain.com

# 数据库密码（使用强密码）
POSTGRES_PASSWORD=your-strong-password-here

# JWT 密钥（必须唯一且足够长）
JWT_SECRET=your-64-char-random-string
JWT_REFRESH_SECRET=another-64-char-random-string

# AI API Key
AI_DEEPSEEK_KEY=sk-your-deepseek-key

# 生产环境必须开启
COOKIE_SECURE=true
```

### 第三步：一键部署

```bash
bash scripts/deploy.sh
```

脚本将自动完成：
1. 环境检查
2. 构建 Docker 镜像
3. 启动数据库服务
4. 执行数据库迁移
5. 启动所有服务
6. 健康检查验证

### 第四步：验证部署

```bash
# 检查所有服务状态
bash scripts/healthcheck.sh

# 访问应用
curl http://your-domain.com
curl http://your-domain.com/api/health
```

---

## 详细配置

### 环境变量说明

| 变量名 | 必填 | 说明 | 示例 |
|--------|------|------|------|
| `APP_PUBLIC_URL` | ✅ | 前端访问地址 | `https://kapibala.com` |
| `POSTGRES_PASSWORD` | ✅ | 数据库密码 | 强随机字符串 |
| `JWT_SECRET` | ✅ | JWT 签名密钥（64位+） | `openssl rand -hex 64` |
| `JWT_REFRESH_SECRET` | ✅ | Refresh Token 密钥 | `openssl rand -hex 64` |
| `AI_DEEPSEEK_KEY` | 推荐 | DeepSeek API Key | `sk-xxx` |
| `REDIS_PASSWORD` | 推荐 | Redis 密码 | 强随机字符串 |
| `SMS_PROVIDER` | 可选 | 短信服务商 | `mock`/`aliyun` |
| `OAUTH_GITHUB_ID` | 可选 | GitHub OAuth | 从 GitHub 获取 |

### Docker Compose 服务说明

| 服务 | 说明 | 默认端口 |
|------|------|---------|
| `postgres` | PostgreSQL 16 数据库 | 5432（仅内网） |
| `pgbouncer` | 数据库连接池 | 6432（仅内网） |
| `redis` | Redis 7 缓存/队列 | 6379（仅内网） |
| `migrate` | 数据库迁移（一次性） | - |
| `api` | Fastify API 服务 | 4000（仅内网） |
| `worker` | BullMQ 队列消费者 | - |
| `frontend` | Vue SPA（Nginx 静态） | 80（仅内网） |
| `nginx` | 边缘反向代理 | **80/443（对外）** |

---

## SSL 证书配置

### 方法一：Let's Encrypt 自动申请（推荐）

```bash
# 确保域名已解析到服务器 IP
# 确保 80 端口已开放

bash scripts/ssl-init.sh your-domain.com admin@your-domain.com
```

脚本将自动：
1. 申请 Let's Encrypt 证书
2. 切换 Nginx 到 HTTPS 配置
3. 设置自动续期 cron 任务

### 方法二：使用已有证书

```bash
# 将证书文件放到指定目录
cp /path/to/fullchain.pem ./infra/certbot/conf/fullchain.pem
cp /path/to/privkey.pem   ./infra/certbot/conf/privkey.pem

# 切换到 SSL 配置
cp infra/nginx/nginx.ssl.conf infra/nginx/nginx.conf
# 编辑 nginx.conf，将 REPLACE_WITH_YOUR_DOMAIN 替换为你的域名

# 重载 Nginx
docker compose exec nginx nginx -s reload
```

### 证书自动续期

Let's Encrypt 证书有效期 90 天，`ssl-init.sh` 会自动配置 cron 续期：

```bash
# 查看 cron 任务
crontab -l

# 手动续期测试
docker compose run --rm certbot renew --dry-run
```

---

## 水平扩展

### 扩展 API 副本数

```bash
# 启动 4 个 API 副本
docker compose up -d --scale api=4

# 或修改 .env
API_REPLICAS=4
docker compose up -d
```

### 扩展数据库连接池

修改 `.env` 中的 PgBouncer 配置：

```bash
# 最大客户端连接数（建议 = API副本数 × 每实例连接数 × 1.2）
PGBOUNCER_MAX_CLIENT_CONN=1200

# 每个数据库的连接池大小
PGBOUNCER_DEFAULT_POOL_SIZE=25
```

### 性能调优参考

| 并发用户 | API 副本 | WEB_CONCURRENCY | PgBouncer Pool | Redis 内存 |
|---------|---------|-----------------|----------------|-----------|
| 100 | 1 | 2 | 10 | 256MB |
| 500 | 2 | 4 | 20 | 512MB |
| 1000 | 4 | 4 | 25 | 1GB |
| 2000 | 8 | 4 | 30 | 2GB |

---

## 监控与日志

### 查看实时日志

```bash
# 所有服务
docker compose logs -f

# 特定服务
docker compose logs -f api
docker compose logs -f nginx

# 最近 100 行
docker compose logs --tail=100 api
```

### 健康检查

```bash
bash scripts/healthcheck.sh
```

### 查看资源使用

```bash
# 实时监控
docker stats

# 磁盘使用
docker system df
```

### 推荐监控方案

生产环境建议接入以下监控工具：

- **Prometheus + Grafana**：指标监控和可视化
- **Loki**：日志聚合
- **Uptime Kuma**：可用性监控（开源，自部署）

---

## 数据库备份与恢复

### 手动备份

```bash
bash scripts/backup.sh
```

### 定时自动备份

```bash
# 每天凌晨 2 点备份，保留 30 天
crontab -e
# 添加：
0 2 * * * cd /path/to/kapibala && bash scripts/backup.sh >> /var/log/kapibala-backup.log 2>&1
```

### 恢复数据库

```bash
# 解压备份文件
gunzip kapibala_20240101_020000.sql.gz

# 恢复到数据库
docker compose exec -T postgres psql -U kapibala -d kapibala < kapibala_20240101_020000.sql
```

---

## 常见问题

### Q: 容器启动后 API 无法访问

```bash
# 检查 API 日志
docker compose logs api

# 检查数据库迁移是否成功
docker compose logs migrate

# 检查环境变量
docker compose exec api env | grep -E "DATABASE|REDIS|JWT"
```

### Q: 数据库连接失败

```bash
# 检查 PostgreSQL 状态
docker compose exec postgres pg_isready -U kapibala

# 检查 PgBouncer 状态
docker compose exec pgbouncer pg_isready -h 127.0.0.1 -p 6432 -U kapibala
```

### Q: Nginx 配置错误

```bash
# 测试配置
docker compose exec nginx nginx -t

# 重载配置
docker compose exec nginx nginx -s reload
```

### Q: 前端构建失败

```bash
# 查看构建日志
docker compose build --no-cache frontend 2>&1 | tail -50

# 检查 Node.js 版本
docker run --rm node:20-alpine node --version
```

### Q: 如何更新到新版本

```bash
# 拉取最新代码
git pull origin main

# 重新部署
bash scripts/deploy.sh --update
```

---

## 安全加固

### 服务器基础安全

```bash
# 1. 更新系统
apt update && apt upgrade -y

# 2. 配置防火墙（只开放必要端口）
ufw allow 22/tcp   # SSH
ufw allow 80/tcp   # HTTP
ufw allow 443/tcp  # HTTPS
ufw enable

# 3. 禁止 root SSH 登录
sed -i 's/PermitRootLogin yes/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart sshd

# 4. 安装 fail2ban（防暴力破解）
apt install fail2ban -y
```

### 应用安全配置

```bash
# 1. 使用强密钥（必须）
JWT_SECRET=$(openssl rand -hex 64)
JWT_REFRESH_SECRET=$(openssl rand -hex 64)
POSTGRES_PASSWORD=$(openssl rand -base64 32)
REDIS_PASSWORD=$(openssl rand -base64 32)

# 2. 生产环境必须开启 HTTPS
COOKIE_SECURE=true

# 3. 限制 CORS 来源
CORS_ORIGIN=https://your-domain.com

# 4. 不要在生产环境开启 Swagger
ENABLE_SWAGGER=false
```

### 数据库安全

```bash
# 1. 数据库端口不对外暴露（docker-compose.yml 中已配置 127.0.0.1）
# 2. 定期备份（见备份章节）
# 3. 定期更换数据库密码
# 4. 使用只读账号进行数据分析
```

---

## 联系支持

如遇到部署问题，请提交 Issue 或联系技术支持。
