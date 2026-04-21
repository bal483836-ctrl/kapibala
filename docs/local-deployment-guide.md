# kapibala 社区平台 - 本地完整部署指南

本文档将指导你如何在本地个人电脑上，从零开始完整部署 kapibala 社区平台的开发环境。项目采用前后端分离架构，前端使用 Vue 3 + Vite，后端使用 Fastify + Prisma，数据库为 PostgreSQL 和 Redis。

## 1. 环境准备

在开始之前，请确保你的电脑上已安装以下基础软件：

| 软件名称 | 最低版本要求 | 作用说明 |
|----------|--------------|----------|
| **Node.js** | v20.0.0+ | 运行前端和后端代码的基础环境 |
| **pnpm** | v8.0.0+ | 推荐的 Node.js 包管理器（比 npm 更快） |
| **Docker** | 最新版 | 运行数据库（PostgreSQL/Redis）及配套服务 |
| **Docker Compose** | v2.0.0+ | 编排本地容器服务 |
| **Git** | 最新版 | 克隆和管理代码仓库 |

*提示：你可以通过 `node -v`、`docker -v` 等命令检查软件是否已正确安装。*

## 2. 获取代码与环境变量配置

首先，将项目代码克隆到本地，并配置必要的环境变量。

```bash
# 1. 克隆代码仓库（请替换为实际仓库地址）
git clone https://github.com/bal483836-ctrl/h.git kapibala
cd kapibala

# 2. 切换到开发分支
git checkout feature/vue-commercial-rebuild

# 3. 复制环境变量模板
cp .env.example .env
```

打开项目根目录下的 `.env` 文件，你可以保留大部分默认配置。但为了安全和功能完整，建议修改以下几项：

- `JWT_SECRET` 和 `JWT_REFRESH_SECRET`：修改为随机的长字符串。
- `POSTGRES_PASSWORD`：修改为你自定义的数据库密码。
- `AI_DEEPSEEK_KEY`：填入你的 DeepSeek API Key（用于驱动平台内的 AI 助手和功能）。

## 3. 启动数据库服务

kapibala 依赖 PostgreSQL 和 Redis。我们使用 Docker Compose 来一键启动它们。

```bash
# 在项目根目录下，启动所有基础设施容器
# -d 表示在后台运行
docker compose up -d postgres redis pgbouncer
```

启动完成后，你可以通过 `docker ps` 查看容器状态。`postgres` 应该运行在 `5432` 端口，`redis` 运行在 `6379` 端口，`pgbouncer`（连接池）运行在 `6432` 端口。

## 4. 后端部署与数据初始化

后端位于 `backend` 目录下，负责处理 API 请求和数据库交互。

```bash
# 1. 进入后端目录
cd backend

# 2. 安装依赖
pnpm install

# 3. 初始化 Prisma 客户端
pnpm prisma:generate

# 4. 执行数据库迁移（自动建表）
pnpm prisma:migrate

# 5. 写入初始数据（Seed）
# 这一步非常重要！它会在数据库中创建一个超级管理员账号，并写入初始分类等数据。
pnpm prisma:seed
```

**初始账号说明：**
执行 `pnpm prisma:seed` 后，数据库中将包含以下默认账号：
- **超级管理员**：账号 `admin`，密码 `admin`（拥有最高权限）。
- **官方运营号**：账号 `kapibala`，密码 `kapibala123`。

```bash
# 6. 启动后端开发服务器
pnpm run dev
```

启动成功后，终端会提示服务器正在监听 `http://localhost:4000`。你可以访问 `http://localhost:4000/docs` 查看 Swagger API 文档。

## 5. 前端部署

前端位于 `frontend` 目录下，负责展示用户界面。

```bash
# 1. 新开一个终端窗口，进入前端目录
cd ../frontend

# 2. 安装依赖
pnpm install

# 3. 启动前端开发服务器
pnpm run dev
```

启动成功后，终端会提示 Vite 服务器正在运行，通常是 `http://localhost:5173`。

## 6. 访问与测试

现在，前后端服务均已在本地运行。

1. **访问平台**：打开浏览器，访问 `http://localhost:5173`。你应该能看到 kapibala 社区的首页。
2. **登录测试**：
   - 点击右上角的「登录」按钮。
   - 在弹出的登录框中，由于本地没有配置短信/邮件发送服务，请**直接输入密码**进行登录。
   - 输入手机号 `admin`（或邮箱 `admin@kapibala.com`），密码 `admin`，点击登录。
   - 登录成功后，你可以体验发布帖子、写笔记等完整功能。

## 7. 常见问题排查

- **数据库连接失败**：请检查 Docker 容器是否正常运行，以及 `.env` 文件中的 `DATABASE_URL` 密码是否与 `docker-compose.yml` 中的设置一致。
- **依赖安装过慢**：建议配置淘宝镜像源：`pnpm config set registry https://registry.npmmirror.com`。
- **端口冲突**：如果 `4000` 或 `5173` 端口被占用，可以在 `.env` 中修改 `PORT`，或在前端 `vite.config.ts` 中修改 `server.port`。

---
*文档生成时间：2026年4月15日*
