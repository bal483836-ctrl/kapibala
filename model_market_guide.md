# AI 模型市场商业化接入指南（DeepSeek & Kimi）

本文档详细说明了如何在 Kapibala 社区的 AI 模型市场中真实接入 DeepSeek 和 Kimi（Moonshot）大模型，以实现高并发商业化运营。代码层面的逻辑（并发控制、计费、模型路由）已在系统中完善，接下来需要您完成商务和 API 申请工作。

## 一、 需要申请的内容与步骤

要让系统真实运作，您需要向这两家公司申请企业级 API 访问权限。

### 1. 申请 DeepSeek API

DeepSeek 提供极高性价比的推理和对话模型。

*   **申请地址**：[DeepSeek 开放平台](https://platform.deepseek.com/)
*   **操作步骤**：
    1.  注册并登录 DeepSeek 开放平台。
    2.  进入“API Keys”页面，点击“创建 API Key”。
    3.  进入“充值”页面，进行企业认证并充值。
    4.  **注意**：DeepSeek 目前的并发限制（RPM/TPM）是根据账户余额和系统整体负载动态调整的。为了支持高并发，建议初始充值金额在 1000 元以上，并绑定企业信息。

### 2. 申请 Kimi (Moonshot) API

Kimi（月之暗面）在长文本处理和多模态理解方面表现优异。

*   **申请地址**：[Moonshot AI 开放平台](https://platform.moonshot.cn/)
*   **操作步骤**：
    1.  注册并登录 Moonshot 开放平台。
    2.  进入“API Key 管理”页面，创建新的 API Key。
    3.  进入“账单与充值”页面进行充值。
    4.  **并发提升**：默认账户的并发限制较低（通常是 3 RPM）。要支持高并发商业化，必须在平台提交**企业认证**，并在“工单/联系我们”中申请提升并发额度（建议申请至少 100 RPM 和 1M TPM）。

## 二、 系统环境变量配置

获取到 API Key 后，需要在服务器后端的环境变量配置文件（或部署环境的 `.env` 文件）中填入以下信息。系统代码已经为您预设了这些变量和真实的默认计费价格：

```env
# --- DeepSeek 配置 ---
AI_DEEPSEEK_KEY="your_deepseek_api_key_here"
AI_DEEPSEEK_BASE_URL="https://api.deepseek.com"

# DeepSeek 计费配置（人民币/百万 token，已按官方最新价格预设）
AI_PRICE_DEEPSEEK_CHAT_INPUT_CNY_PER_MTOK=1
AI_PRICE_DEEPSEEK_CHAT_OUTPUT_CNY_PER_MTOK=2
AI_PRICE_DEEPSEEK_REASONER_INPUT_CNY_PER_MTOK=3
AI_PRICE_DEEPSEEK_REASONER_OUTPUT_CNY_PER_MTOK=6

# --- Kimi (Moonshot) 配置 ---
AI_KIMI_KEY="your_kimi_api_key_here"
AI_KIMI_BASE_URL="https://api.moonshot.cn/v1"

# Kimi 计费配置（人民币/百万 token，已按 K2.6 最新价格预设）
AI_PRICE_KIMI_INPUT_CNY_PER_MTOK=4.2
AI_PRICE_KIMI_OUTPUT_CNY_PER_MTOK=18
AI_PRICE_KIMI_THINKING_INPUT_CNY_PER_MTOK=4.2
AI_PRICE_KIMI_THINKING_OUTPUT_CNY_PER_MTOK=18

# --- 高并发控制配置 ---
# 单个用户的最大并发请求数
AI_CONCURRENCY_LIMIT_PER_USER=5
# 全局最大并发请求数（根据您申请到的 API 额度调整）
AI_CONCURRENCY_LIMIT_GLOBAL=200
# 最大排队请求数（超出此数值将直接拒绝请求）
AI_REQUEST_QUEUE_MAX=1000
```

## 三、 已完善的系统架构说明

为了保证高并发和商业化的稳定运行，系统已经为您实现了以下核心架构：

### 1. 并发控制与排队机制 (`ai-concurrency.ts`)

商业化运营最怕的就是上游 API 报 `429 Too Many Requests`。系统已实现：
*   **令牌桶限流**：严格控制全局并发（默认 200）和单用户并发（默认 5）。
*   **请求排队**：当并发达到上限时，新请求不会立刻失败，而是进入内存队列等待（最多排队 30 秒）。
*   **熔断机制 (Circuit Breaker)**：如果上游 API（如 DeepSeek 服务器宕机）连续 5 次报错，系统会自动熔断该提供商 60 秒，避免无效请求堆积导致服务器崩溃。

### 2. 精准计费与配额扣减 (`ai-metering.ts`)

*   系统会自动区分不同模型的计费单价（例如 DeepSeek V3 与 R1 价格不同，Kimi K2.6 与 K2 Thinking 价格不同）。
*   在每次请求前，会预估 Token 数量并检查用户钱包余额/配额。
*   请求完成后，根据实际消耗的 Input/Output Token 数量进行精确扣费，并记录详细的消费日志。

### 3. 真实模型数据展示 (`wallet.ts`)

模型市场前端将直接展示真实的商业化数据，包括：
*   **DeepSeek 系列**：V4 Pro（1M 上下文旗舰）、V4 Flash（超低价）、V3 (Chat)、R1 (推理)。
*   **Kimi 系列**：K2.6（多模态旗舰）、K2.5、K2 Thinking（深度推理）。
*   包含真实的上下文窗口、延迟预估、能力标签（如“工具调用”、“视觉”）和真实的人民币计费价格。

## 四、 后续运营建议

1.  **监控告警**：定期查看后台的 `api_usage_logs` 表，监控各模型的调用量和失败率。
2.  **动态调价**：如果需要赚取差价（溢价），可以直接修改 `.env` 中的 `AI_PRICE_*` 变量，系统计费会自动按新价格执行。
3.  **多 Key 轮询**：当单 Key 额度无法满足需求时，可以考虑在 `ai.ts` 中扩展多 Key 轮询机制（目前系统支持单 Key 熔断和排队，已能应对中等规模并发）。
