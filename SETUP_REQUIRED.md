# SETUP_REQUIRED — 上线前你必须提供/申请的配置

> 这是一份对 `kapibala` 商业化上线（支撑 10k+ 账号）前必须完成的配置清单。
> 本文件按"影响面 · 申请路径 · 配置项 · 校验方法"记录。
> 本分支（`claude/test-and-fix-ai-features-RcHBA`）已经把所有能在代码侧解决的问题都解决了；
> 下面列出的每一项都依赖你在外部系统里申请密钥 / 开通服务。

---

## 一、AI 提供方（必须至少配一家，否则整个站点只能用 Mock）

当前后端已经接入了 DeepSeek / OpenAI / Anthropic 三家的 **真实 SSE 流式** 接口
（见 `backend/src/services/ai.ts`）。如果你一家都不配置，后端会自动回退到
`mock` provider，但所有返回都是占位文本，不适合生产。

建议优先配 DeepSeek（性价比高，国内访问稳定），再补一家海外模型做降级。

| 环境变量 | 去哪申请 | 说明 |
| --- | --- | --- |
| `AI_DEEPSEEK_KEY` | <https://platform.deepseek.com> → API Keys | 必配。建议再在“模型管理”里把 `deepseek-chat` 与 `deepseek-reasoner` 同时打开。 |
| `AI_DEEPSEEK_BASE_URL` | 默认 `https://api.deepseek.com`，国内可走自己的反向代理 | 可选；自建网关时填网关地址。 |
| `AI_OPENAI_KEY` | <https://platform.openai.com/api-keys> | 可选；用于降级或给高级用户选 GPT-4.1/4o-mini。 |
| `AI_ANTHROPIC_KEY` | <https://console.anthropic.com/settings/keys> | 可选；用于 Claude 3.5 / 4.6。 |
| `AI_DEFAULT_MODEL` | 推荐 `deepseek-v3` | 主站默认模型。 |
| `AI_SIMPLE_TASK_MODEL` / `AI_COMPLEX_TASK_MODEL` / `AI_GHOST_MODEL` / `AI_INLINE_MODEL` / `AI_FALLBACK_MODEL` | 由你决定 | 不配则沿用默认路由。 |
| `AI_PRICE_DEEPSEEK_CHAT_INPUT_CNY_PER_MTOK` 等 4 个价格常量 | DeepSeek 官网价格表 | 用于用户 AI 成本统计。未配就是 0 元，钱包记账会偏低。 |

**校验方法**：后端启动后 `GET /api/ai/models` 返回的 items 里应包含 `deepseek`
而不只是 `mock`；前端笔记页的 AI 助手发一条消息，应该看到真实模型的回答，而不是
"（模拟回复）……"。

---

## 二、数据库与缓存（没有就启动不了）

| 环境变量 | 申请/部署路径 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 自建 PostgreSQL 15+ 或 RDS / Supabase | 必须。建议 `max_connections>=400`。 |
| `DATABASE_DIRECT_URL` | 同上 | 用于 `prisma migrate deploy` 绕过 pgBouncer。 |
| `SHADOW_DATABASE_URL` | 同上 | `prisma migrate dev` 影子库，生产可不配。 |
| `REDIS_URL` | 自建 Redis 7 或 Upstash/阿里云 | 必须。用于 rate limit / pub-sub / 缓存 / SMS 验证码。 |

**校验方法**：`GET /readyz` 返回 `{ok:true, postgres:"fulfilled", redis:"fulfilled"}`。

---

## 三、短信 / 邮件验证码（登录 & 注册依赖）

目前 `SMS_PROVIDER=mock` 时验证码只打到后端日志（`[sms:mock] 13800000000 -> 123456`），
**生产必须换成真实短信服务**。

| 环境变量 | 申请路径 | 说明 |
| --- | --- | --- |
| `SMS_PROVIDER` | `aliyun` 或 `tencent` | 生产必选其一。 |
| `SMS_ACCESS_KEY` / `SMS_SECRET_KEY` | 阿里云 RAM 或 腾讯云 CAM | 短信子用户，仅给短信发送权限。 |
| `SMS_SIGN_NAME` | 阿里云短信 / 腾讯云短信 控制台申请签名 | 例如"卡皮巴拉社区"，需备案审核。 |
| `SMS_TEMPLATE` | 同上，申请模板 | 例如"您的验证码是 ${code}，5 分钟内有效"。 |

> **注意：后端 `services/sms.ts` 里针对 aliyun/tencent 的实际调用留了 TODO。**
> 本分支没有改这一部分（避免误调真实短信接口）；上线前需要在 `backend/src/services/sms.ts`
> 里接入阿里云 `dysmsapi` 或腾讯云 `sms` SDK，当 `SMS_PROVIDER !== 'mock'` 时真实发送。

校验方法：用真实手机号点"发送验证码"，5 分钟内能收到。

---

## 四、第三方登录（可选，但按钮已经上线）

前端登录 Modal 已经把 4 个 OAuth 按钮做出来了，没配密钥点击会提示"该 OAuth 通道未启用"。

| 提供方 | 申请路径 | 需要配置 |
| --- | --- | --- |
| Google | <https://console.cloud.google.com/apis/credentials> → OAuth 2.0 Client | `OAUTH_GOOGLE_ID`, `OAUTH_GOOGLE_SECRET` |
| GitHub | <https://github.com/settings/developers> → New OAuth App | `OAUTH_GITHUB_ID`, `OAUTH_GITHUB_SECRET` |
| 微信开放平台 | <https://open.weixin.qq.com/> | `OAUTH_WECHAT_APPID`, `OAUTH_WECHAT_SECRET`（需要资质） |
| QQ 互联 | <https://connect.qq.com/> | `OAUTH_QQ_APPID`, `OAUTH_QQ_SECRET`（需要资质） |
| **回调基地址** | 固定格式 | `OAUTH_CALLBACK_BASE=https://你的域名/api/auth/oauth` |

回调 URL 需要在各平台注册：`${OAUTH_CALLBACK_BASE}/{google|github|wechat|qq}/callback`。

> 后端 Google / GitHub 完整回调已经实现；微信 / QQ 目前只实现了生成授权 URL，
> callback 端点尚未接入（当前分支未动）。上线前需补 `/auth/oauth/wechat/callback`
> 和 `/auth/oauth/qq/callback`。

---

## 五、对象存储（生产必须，否则附件 / 视频 / 头像只能存本地磁盘）

本地开发可以保持 `SERVE_LOCAL_UPLOADS=true`，生产必须改成 S3 兼容存储。

| 环境变量 | 说明 |
| --- | --- |
| `SERVE_LOCAL_UPLOADS` | 生产设 `false` |
| `S3_ENDPOINT` | 阿里云 OSS / 腾讯云 COS / AWS S3 / 七牛 Kodo 的 endpoint |
| `S3_REGION` | 例如 `cn-hangzhou` |
| `S3_BUCKET` | 提前建好的桶名 |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | RAM / CAM 子账户，仅给该桶的读写权限 |
| `S3_PUBLIC_BASE` | 桶的 CDN 公共访问前缀，例如 `https://cdn.kapibala.cn` |
| `S3_FORCE_PATH_STYLE` | 自建 MinIO 填 `true`，其他默认 `false` |

> `backend/src/routes/upload.ts` 当前使用的是本地落盘 + Fastify static。
> 上线前需要在 upload 路由里接 `@aws-sdk/client-s3` 做预签名 URL（代码骨架已预留）。

---

## 六、支付（钱包充值 / 提现 / 服务订单结算）

| 环境变量 | 申请路径 |
| --- | --- |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | <https://dashboard.stripe.com>（海外收款） |
| `ALIPAY_APP_ID`, `ALIPAY_PRIVATE_KEY` | <https://open.alipay.com> + 商户资质 |
| `WECHAT_PAY_MCHID`, `WECHAT_PAY_PRIVATE_KEY` | <https://pay.weixin.qq.com> + 商户资质 |

> `routes/wallet.ts` 的 topup/withdraw 目前返回 payUrl 占位，生产要接入真实网关签名 & 异步回调。

---

## 七、视频 CDN / 转码（可选）

视频发布目前是 `videoUrl` 直链存数据库，适合 MVP 阶段。规模化后建议接：

* 阿里云 VOD（`video-on-demand`）
* 腾讯云 VOD
* AWS MediaConvert + CloudFront

需要申请 AccessKey，以及把上传改成 VOD 客户端上传 + 转码回调。

---

## 八、监控与日志（建议上线前就接入）

| 项 | 推荐工具 |
| --- | --- |
| 应用指标 | Prometheus + Grafana（Fastify 可挂 `/metrics`） |
| 错误追踪 | Sentry（`@sentry/node` + `@sentry/vue`） |
| 日志聚合 | Loki / 阿里云 SLS / 腾讯云 CLS |
| 业务埋点 | PostHog / GrowingIO（前端已预留 window 埋点位） |

---

## 九、域名 / 证书 / CDN

* 至少 1 个已备案的域名（国内必须备案），建议：`kapibala.cn` + `api.kapibala.cn`
* 前端放 CDN，后端放 Nginx 反代
* 证书用 Let's Encrypt + certbot 或云厂商 SSL
* Cookie 走 `COOKIE_SECURE=true` + `COOKIE_SAME_SITE=none` + `COOKIE_DOMAIN=.kapibala.cn`

校验方法：`https://kapibala.cn` 首次打开有登录态，`/api/auth/me` 能成功刷新。

---

## 十、法务 / 合规（商业化必做）

* 《用户协议》《隐私政策》《社区自律公约》必须有（前端未接入，建议加到 Settings）
* ICP 备案 + 公安备案
* 若涉及 AI 生成内容：《生成式人工智能服务管理暂行办法》算法备案
* 支付页面必须有商户主体信息

---

## 十一、一键自检表（部署后在服务器上跑）

```bash
# 1. 核心健康检查
curl https://你的域名/api/health
curl https://你的域名/api/readyz

# 2. AI 真实连通
curl -X POST https://你的域名/api/ai/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"你是谁"}]}'
# 期望：route.providerId 不是 "mock"

# 3. 短信（换成真实手机号）
curl -X POST https://你的域名/api/auth/sms \
  -H 'Content-Type: application/json' -d '{"phone":"138XXXXXXXX"}'
# 期望：收到真实短信

# 4. 上传
curl -X POST -F 'file=@/tmp/a.png' https://你的域名/api/uploads -H "Authorization: Bearer <token>"
# 期望：url 指向 S3 公共域
```

---

## 十二、当前仓库已经完成的事（无需你重复处理）

* **AI 真实 SSE 流式**：DeepSeek / OpenAI / Anthropic 三家流式都已接通（之前是"先全量拉完再伪造分片"）。
* **SSE 鉴权**：前端流式请求现在会带 `Authorization: Bearer <token>` + `credentials: include`，配额扣减可正确归属到用户。
* **AI 路由兜底**：当没有任何真实 provider 时，自动回落到 mock（含流式），前端不会死链。
* **笔记 ghost 接口**：`NoteApi.ghost` 原本用错了参数名（`prompt/context`），已改回 `prefix/suffix/context`，与后端 `/ai/ghost` 一致。
* **后端回归测试**：`src/services/ai.test.ts` / `ai-metering.test.ts` / `routes/learn.test.ts` / `services/auth.test.ts`，覆盖模型路由、Token 估算、fallback 计划、Auth helper，一共 29 个用例，`npm run test` 全绿。
* **TypeScript 清零**：`backend` `tsc --noEmit` 0 错误；`frontend` `vue-tsc --noEmit` 0 错误；`vite build` 成功。
* **Auth 刷新 cookie**：`/auth/refresh` 原本硬编码 cookie 参数绕过 `COOKIE_SECURE / COOKIE_DOMAIN` 配置，已改为统一的 `refreshCookieOptions`。

---

## 十三、还没做、但已经提需求单的事

以下是本分支有意没动的部分，因为它们需要你先提供外部资质后才能联调。
上线前请把下面每项都跑一遍：

1. **阿里云/腾讯云短信真实发送**（见第三节）。
2. **微信 / QQ OAuth callback**（见第四节）。
3. **S3 预签名上传 + 前端直传**（见第五节）。
4. **支付回调 webhook**（见第六节）。
5. **视频 CDN 转码**（见第七节）。

完成后，把对应环境变量补齐，这个产品就可以正式面向 10k+ 用户开放了。
