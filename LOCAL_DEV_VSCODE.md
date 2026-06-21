# 在 VSCode 里把 kapibala 跑起来（新手向 · 从拉代码到登录）

这份文档手把手带你在本地（Windows / macOS / Linux 都适用）用 VSCode 把整个项目跑起来。
全程大约 10～15 分钟。看不懂的地方按顺序照抄命令即可。

> 项目结构：
> - `backend/` —— 后端 API（Fastify + Prisma + PostgreSQL + Redis）
> - `frontend/` —— 前端站点（Vue 3 + Vite）
> 你需要**同时把这两个跑起来**，前端再去调后端。

---

## 0. 先装好这些工具（只需一次）

| 工具 | 版本 | 下载 |
| --- | --- | --- |
| Node.js | **20.19+ 或 22.12+**（推荐 22 LTS） | <https://nodejs.org> |
| pnpm | 9 或 10 | 装好 Node 后执行 `npm i -g pnpm` |
| Docker Desktop | 最新版（用来一键起数据库） | <https://www.docker.com/products/docker-desktop> |
| VSCode | 最新版 | <https://code.visualstudio.com> |

> 为什么要 Docker？因为后端依赖 **PostgreSQL** 和 **Redis** 两个服务。
> 用 Docker 一条命令就能起好，不用自己在电脑上安装数据库。

验证安装（在终端里执行，能打印版本号就 OK）：

```bash
node -v      # 期望 v20.19+ 或 v22.x
pnpm -v      # 期望 9.x 或 10.x
docker -v    # 期望能打印 Docker version
```

**推荐的 VSCode 插件**（左侧扩展面板搜索安装）：
- `Vue - Official`（Vue 3 语法/类型）
- `Prisma`（数据库 schema 高亮）
- `ESLint`
- `Prettier`

---

## 1. 拉取代码并用 VSCode 打开

```bash
# 把仓库地址换成你自己的
git clone <你的仓库地址> kapibala
cd kapibala
code .          # 用 VSCode 打开当前目录
```

在 VSCode 里用快捷键 `` Ctrl+`  ``（反引号）打开**集成终端**。后面所有命令都在这里敲。
建议开两个终端标签：一个跑后端，一个跑前端（终端右上角的 `+` 号新建）。

---

## 2. 启动数据库（PostgreSQL + Redis）

项目已经准备好了本地专用的 compose 文件，**只起数据库**，不碰应用：

```bash
docker compose -f docker-compose.local.yml up -d
```

第一次会拉取镜像，稍等一会儿。看到 postgres / redis 都是 `Started` / `healthy` 就成功了。

> 检查状态：`docker compose -f docker-compose.local.yml ps`
> 关闭：`docker compose -f docker-compose.local.yml down`（加 `-v` 会连数据一起清空）

---

## 3. 启动后端（终端标签 1）

```bash
cd backend
cp .env.example .env          # 生成本地配置（默认值就能直接用）
pnpm install                  # 安装依赖
pnpm db:setup                 # 建表 + 生成 Prisma Client + 灌入演示数据（含 3 个账号）
pnpm dev                      # 启动后端，热重载在 http://localhost:4000
```

看到日志里出现 `Server listening on http://0.0.0.0:4000` 就启动好了。

验证后端健康（另开一个终端或浏览器访问）：

```bash
curl http://localhost:4000/health    # 期望 {"ok":true,...}
curl http://localhost:4000/readyz    # 期望 postgres / redis 都是 "fulfilled"
```

> 说明：
> - `pnpm db:setup` 只在**第一次**或想**重置演示数据**时跑；之后日常启动只要 `pnpm dev`。
> - 本地用 `prisma db push` 直接把表结构同步到数据库（不走迁移历史，更省心）。
> - 没配 AI Key 时，AI 功能会自动回退到 mock（模拟回复），不影响登录和浏览。
>   想要真实 AI 回复，把你自己的 DeepSeek Key 填到 `backend/.env` 的 `AI_DEEPSEEK_KEY=` 即可。

---

## 4. 启动前端（终端标签 2）

```bash
cd frontend          # 注意：从项目根目录进 frontend
cp .env.example .env # 生成前端配置（默认指向 localhost:4000 后端）
pnpm install
pnpm dev             # 启动前端，热重载在 http://localhost:5173
```

浏览器打开 **<http://localhost:5173>** 就能看到站点了。

---

## 5. 三个演示账号（直接登录体验）

点右上角登录，选择「账号密码」方式登录：

| 用户名 | 密码 | 角色 | 能干什么 |
| --- | --- | --- | --- |
| `admin01` | `admin123456` | 管理员 ADMIN | 浏览全部功能 + 进入后台 `/admin` |
| `creator01` | `creator123456` | 创作者 CREATOR | 发布文章 / 视频 / 服务 |
| `user01` | `user123456` | 普通用户 USER | 浏览、收藏、学习、写笔记（已预置收藏和笔记） |

> 仓库里还保留了其它历史演示账号（如 `admin/admin`、`kapibala/kapibala123`），
> 但**推荐用上面这三个**，角色清晰、开箱即用。

---

## 6. 常见问题排查

| 现象 | 原因 / 解决 |
| --- | --- |
| 登录或帖子接口返回 `503` | 数据库没起或没建表。确认第 2 步 Docker 起好了，并跑过 `pnpm db:setup`。 |
| 后端启动报连不上数据库 | 检查 `backend/.env` 里 `DATABASE_URL` 端口是 `5432`（本地直连），不是 `6432`。 |
| `pnpm dev` 报 Node 版本太低 | 升级 Node 到 20.19+ / 22.12+（Vite 8 的要求）。 |
| 端口被占用（4000 / 5173 / 5432） | 关掉占用程序，或改 `.env` 里的 `PORT` / compose 里的端口映射。 |
| AI 回复是「（模拟回复）…」 | 正常，没配真实 Key 时是 mock。需要真实回复就填 `AI_DEEPSEEK_KEY`。 |
| 想重置所有演示数据 | 在 `backend/` 重新跑 `pnpm db:setup`（会重新灌种子，幂等安全）。 |

---

## 7. 日常开发节奏（第一次跑通之后）

每次开始写代码时，只要：

```bash
# 终端 1
docker compose -f docker-compose.local.yml up -d   # 起数据库（已在跑可跳过）
cd backend && pnpm dev
# 终端 2
cd frontend && pnpm dev
```

改后端代码会自动热重载；改前端代码浏览器会自动刷新。

---

## 附：关于数据库迁移的说明（进阶 / 给维护者）

本仓库的 `backend/prisma/migrations/` 历史**不完整**：有若干张表（如 `Idea`、`Service` 等）
当初是用 `prisma db push` 引入的，但对应的建表迁移没有生成/提交。因此：

- **本地开发请用 `prisma db push`（即上文的 `pnpm db:dev` / `pnpm db:setup`）**，它直接以
  `schema.prisma` 为准同步表结构，100% 可用。
- 直接跑 `prisma migrate deploy` 在全新数据库上会报 `relation "xxx" does not exist`。
  本次已补回缺失的 `Idea` 建表迁移，但要让整条迁移链恢复可用，需要维护者择机做一次
  **迁移基线重置**（baseline）后再继续用 `migrate`。
