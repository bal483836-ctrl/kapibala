#!/usr/bin/env node
/**
 * Test Account & Content Seeder (走完整发布 + 后台审核流程)
 *
 * 流程：
 *  1. 通过 Prisma 直连创建 3 个测试账号（CREATOR 角色，跳过 SMS 校验）
 *  2. 用户登录后通过 REST API 提交 Post / Resource / Idea —— 状态进入 pending
 *  3. 以 admin 账号登录后台，对每一条内容调用 /admin/content/.../review (action=approve)
 *  4. 最终验证：以匿名身份调用公开列表接口，确认数据可见
 *
 * 用法：
 *   API_BASE=http://localhost:4000/api node backend/scripts/seed-test-accounts-content.mjs
 *
 * 前置：API 服务已启动 (pnpm dev)
 */

import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import { Buffer } from 'node:buffer'
import { mkdir, writeFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const API = process.env.API_BASE || 'http://localhost:4000/api'
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin'
const TEST_PASSWORD = 'Test@2026Pass'

const prisma = new PrismaClient()

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOAD_DIR = join(__dirname, '..', 'uploads', 'seed-test')

// ───────── 真实素材：从公开可访问源下载封面（GitHub raw / avatars） ─────────
// 这些 URL 在容器网络白名单内验证可用
const COVER_SOURCES = [
  'https://avatars.githubusercontent.com/u/1?s=800',
  'https://avatars.githubusercontent.com/u/9919?s=800',
  'https://avatars.githubusercontent.com/u/14957082?s=800',
  'https://avatars.githubusercontent.com/u/76263028?s=800',
  'https://avatars.githubusercontent.com/u/139895814?s=800',
  'https://avatars.githubusercontent.com/u/4314092?s=800',
  'https://avatars.githubusercontent.com/u/2918581?s=800',
  'https://avatars.githubusercontent.com/u/22918957?s=800',
  'https://avatars.githubusercontent.com/u/124599?s=800',
  'https://avatars.githubusercontent.com/u/365750?s=800',
]

// ───────── 3 个测试账号 ─────────
const TEST_ACCOUNTS = [
  {
    username: 'tester_alpha',
    nickname: 'Alpha · AI 研究员',
    bio: '专注大模型推理与本地部署，分享实战经验与开源工具',
    headline: 'LLM Researcher · Local AI Advocate',
    tags: ['LLM', '本地部署', '量化'],
    role: 'CREATOR',
  },
  {
    username: 'tester_beta',
    nickname: 'Beta · 数据科学家',
    bio: '数据集构建与清洗、RAG 评测、多模态训练流程',
    headline: 'Data Scientist · RAG Specialist',
    tags: ['数据集', 'RAG', '评测'],
    role: 'CREATOR',
  },
  {
    username: 'tester_gamma',
    nickname: 'Gamma · 全栈工程师',
    bio: '把 AI 能力做成产品 —— 工具、Agent、MCP 服务',
    headline: 'AI App Builder · MCP Engineer',
    tags: ['Agent', 'MCP', '工具'],
    role: 'CREATOR',
  },
]

// ───────── 内容素材：3 个账号 × 多类型，覆盖真实主题 ─────────
const POSTS_BY_ACCOUNT = {
  tester_alpha: [
    {
      title: '在 24GB 消费显卡上跑 Llama-3-70B：8-bit 量化全攻略',
      tags: ['LLM', '量化', '本地部署', 'Llama'],
      category: '技术分享',
      type: 'article',
      contentMarkdown:
`# 在 24GB 消费显卡上跑 Llama-3-70B

> 一台 4090 + 32GB 内存能不能跑动 70B？答案是：**可以，前提是用对方法。**

## 1. 为什么需要量化

原始 FP16 的 Llama-3-70B 权重约 140GB，远超单卡显存。常见量化方案：

| 方案 | 显存占用 | 速度 | 质量损失 |
| --- | --- | --- | --- |
| Q4_K_M (GGUF) | ~40GB | 中 | 小 |
| Q5_K_M (GGUF) | ~50GB | 中 | 极小 |
| AWQ 4bit | ~38GB | 快 | 小 |
| GPTQ 4bit | ~38GB | 快 | 中 |

## 2. 推荐组合

- **推理引擎**：llama.cpp (HEAD) + CUDA backend
- **权重**：meta-llama/Llama-3-70B-Instruct → 用 \`llama-quantize\` 转为 Q4_K_M
- **上下文**：8K 起步，通过 \`-c 8192 --flash-attn\` 开启 FlashAttention

## 3. 实测数据

| 任务 | tokens/s | 显存 |
| --- | --- | --- |
| 短问答 | 17.5 | 22.8GB |
| 长上下文 (6K) | 9.2 | 23.4GB |
| Code 生成 | 14.1 | 23.0GB |

## 4. 踩坑记录

1. **驱动版本** 必须 ≥ 535，否则 FlashAttention 直接 OOM
2. **CPU offload** 在 70B 上几乎无收益，反而严重降速
3. **batch=1 才是甜蜜点**，多 batch 显存爆涨

完整脚本与权重 README 见个人主页。`,
    },
    {
      title: 'vLLM vs TGI vs llama.cpp：三大推理引擎横评',
      tags: ['推理引擎', 'vLLM', 'TGI', '性能'],
      category: '深度评测',
      type: 'article',
      contentMarkdown:
`# 三大推理引擎横评

跑了一整周的压测，结论先放最前：**没有银弹，按场景选**。

## TL;DR

- **vLLM**：吞吐之王，PagedAttention 真香，适合 API 服务
- **TGI**：HuggingFace 亲儿子，量化/SafeTensors 友好
- **llama.cpp**：边缘/本地 / 多语言绑定全面，CPU 也能跑

## 压测环境

- 模型：Qwen2.5-7B-Instruct
- GPU：A100 40GB ×1
- 客户端：Locust，64 并发
- prompt 长度：~512 tokens；生成长度：256 tokens

## 数据

| 引擎 | 平均延迟 | P95 | 吞吐 (req/s) |
| --- | --- | --- | --- |
| vLLM 0.6 | 1.8s | 3.1s | 31.6 |
| TGI 2.3 | 2.4s | 4.2s | 23.0 |
| llama.cpp | 5.7s | 9.3s | 8.4 |

## 选型建议

- **B2B API 服务** → vLLM
- **强调安全/沙箱** → TGI
- **边缘 / 移动端 / 0 GPU** → llama.cpp

## 配置示例

\`\`\`yaml
# vLLM
python -m vllm.entrypoints.openai.api_server \\
  --model Qwen/Qwen2.5-7B-Instruct \\
  --tensor-parallel-size 1 \\
  --gpu-memory-utilization 0.9 \\
  --max-model-len 8192
\`\`\``,
    },
  ],
  tester_beta: [
    {
      title: '从零搭建 RAG 评测体系：RAGAS + Ragas + 自建 GoldenSet',
      tags: ['RAG', '评测', 'RAGAS', '数据集'],
      category: '工程实践',
      type: 'article',
      contentMarkdown:
`# 从零搭建 RAG 评测体系

> 没有评测就没有迭代。本文给出一套可落地、可复现的 RAG 评测方案。

## 评测指标三件套

1. **Faithfulness** —— 回答是否忠于上下文（防幻觉）
2. **Answer Relevancy** —— 是否答到了点上
3. **Context Precision/Recall** —— 检索质量

## 流程

1. **GoldenSet 构建**
   - 从业务真实问题中抽样 200 条
   - 人工标注理想回答 + 命中文档
2. **自动指标 (RAGAS)**
   - LLM-as-Judge，跑 4 个核心指标
   - 用 Qwen2.5-72B 做评测员，比 GPT-3.5 稳定且便宜
3. **人工抽检 (10%)**
   - 校准 LLM 评分，防止评测员偏差

## 经验

- 评测员模型必须 ≥ 答题模型一档
- 同一指标用两套 prompt 跑，取均值
- 把 P50/P95 一起报，平均数会骗人`,
    },
    {
      title: '中文医疗问答 GoldenSet 100：发布与使用说明',
      tags: ['数据集', '医疗', '问答', '中文'],
      category: '数据集',
      type: 'article',
      contentMarkdown:
`# 中文医疗问答 GoldenSet 100

> 经过 3 名持证医师交叉审核的 100 条高质量问答，可作为医疗 RAG / 微调评测基线。

## 字段

| 字段 | 说明 |
| --- | --- |
| question | 用户问题 |
| ideal_answer | 标准回答 |
| evidence | 引用的指南章节 |
| difficulty | 0-3，认知复杂度 |

## 许可

CC-BY-NC-SA 4.0 —— 仅限非商业研究用途，须署名。

## 使用示例

\`\`\`python
import json
with open('medical_qa_100.json') as f:
    data = json.load(f)
for row in data[:3]:
    print(row['question'])
\`\`\`

## 已知局限

- 仅涵盖内科 + 全科常见问题
- 不含影像 / 病理 / 急诊场景`,
    },
  ],
  tester_gamma: [
    {
      title: '把 OpenAI 工具调用接到 MCP：一份能跑的端到端示例',
      tags: ['MCP', 'Tool Use', 'Agent', 'OpenAI'],
      category: 'Agent 开发',
      type: 'article',
      contentMarkdown:
`# 把 OpenAI 工具调用接到 MCP

> MCP (Model Context Protocol) 把工具、资源、Prompt 标准化。本文展示如何让 GPT-4 通过 MCP 调用本地工具。

## 架构

\`\`\`
GPT-4 (function calling)
   ↕  我们的桥接器
MCP Server  (本地)
   ↕
真实工具：文件系统 / Shell / 数据库
\`\`\`

## 核心代码

\`\`\`ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import OpenAI from 'openai'

const mcp = new Client({ name: 'bridge', version: '1.0' })
await mcp.connect(transport)

const tools = (await mcp.listTools()).tools.map(t => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.inputSchema }
}))

const openai = new OpenAI()
const res = await openai.chat.completions.create({
  model: 'gpt-4o',
  messages: [{ role: 'user', content: '帮我列出当前目录的文件' }],
  tools,
})

for (const call of res.choices[0].message.tool_calls ?? []) {
  const result = await mcp.callTool({
    name: call.function.name,
    arguments: JSON.parse(call.function.arguments)
  })
  // 把 result 回灌给 GPT 继续推理...
}
\`\`\`

## 已踩的坑

- MCP 工具 schema 必须是合法 JSON Schema，OpenAI 对 \`anyOf\` 支持差
- 长结果要截断，否则上下文爆炸
- stderr 一定要单独管道，否则 stdio 协议直接挂`,
    },
    {
      title: 'Cursor + MCP：3 个我天天用的本地服务',
      tags: ['Cursor', 'MCP', '开发效率'],
      category: '工具推荐',
      type: 'article',
      contentMarkdown:
`# Cursor + MCP：3 个我天天用的本地服务

## 1. filesystem-mcp

让 Cursor 直接操作任意目录（不只是项目内）。装完后 \`@fs\` 命令秒回。

## 2. git-mcp

\`@git\` 可以让模型生成 commit message、review 当前 diff、给出 rebase 计划。

## 3. db-mcp（自家轮子）

把生产只读副本暴露给 Cursor。复杂 SQL 让模型先写，我 review，省一半时间。

> 重要：千万别把写权限暴露给模型。`,
    },
  ],
}

const MODELS_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: 'qwen2.5-7b-alpha-quant',
      displayName: 'Qwen2.5-7B Alpha 量化版 (Q4_K_M)',
      description: '基于 Qwen2.5-7B-Instruct 重新量化的 GGUF 权重，针对消费级显卡优化，6.5GB 显存即可运行，推理速度比官方 Q4_0 快 ~12%。',
      parameters: '7B',
      context: '32K',
      license: 'Apache-2.0',
      modality: 'text',
      tags: ['LLM', '量化', 'GGUF', '中文'],
      pricing: 'free',
    },
    {
      name: 'llama3-8b-chinese-lora',
      displayName: 'Llama-3-8B 中文增强 LoRA',
      description: '在 1.2M 中文高质量指令数据上做的 LoRA 微调，针对中文上下文理解显著提升，与底座保持兼容。',
      parameters: '8B (LoRA 64M)',
      context: '8K',
      license: 'Llama-3-Community',
      modality: 'text',
      tags: ['LLM', 'LoRA', '中文', 'Llama'],
      pricing: 'free',
    },
  ],
  tester_beta: [
    {
      name: 'bge-small-zh-finetune',
      displayName: 'BGE-Small-ZH 医疗领域微调',
      description: '在医疗问答语料上对 bge-small-zh-v1.5 做继续训练，医疗检索 nDCG@10 从 0.58 提升到 0.71。',
      parameters: '24M',
      context: '512',
      license: 'MIT',
      modality: 'embedding',
      tags: ['Embedding', '医疗', '检索', '中文'],
      pricing: 'free',
    },
  ],
  tester_gamma: [
    {
      name: 'tool-calling-router-1b',
      displayName: 'Tool-Calling Router 1B',
      description: '极小路由模型：判断用户请求应该调用哪个工具。在 12 类工具数据上训练，分类准确率 94.3%。',
      parameters: '1.1B',
      context: '4K',
      license: 'MIT',
      modality: 'text',
      tags: ['Agent', '工具调用', '路由'],
      pricing: 'paid',
      price: 19.9,
    },
  ],
}

const DATASETS_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: 'llama-quant-benchmark-v1',
      description: 'Llama-3 系列在不同量化方案下的吞吐 / 显存 / 困惑度对比，覆盖 8B/70B 两档，共 2400 条记录。',
      size: '12 MB',
      format: 'parquet',
      license: 'CC-BY-4.0',
      tags: ['量化', '基准测试', 'Llama'],
    },
  ],
  tester_beta: [
    {
      name: 'medical-qa-golden-100',
      description: '100 条中文医疗问答金标集，含理想答案、引用证据与难度等级。3 名持证医师交叉审核。',
      size: '380 KB',
      format: 'json',
      license: 'CC-BY-NC-SA-4.0',
      tags: ['医疗', '问答', '中文', 'GoldenSet'],
    },
    {
      name: 'rag-evaluation-prompts-zh',
      description: '中文 RAG 评测 Prompt 模板集合：Faithfulness / Relevancy / Context Recall 全套，可直接喂给 RAGAS。',
      size: '64 KB',
      format: 'jsonl',
      license: 'MIT',
      tags: ['RAG', '评测', 'Prompt'],
    },
  ],
  tester_gamma: [
    {
      name: 'tool-calling-traces-12k',
      description: '12,000 条真实工具调用 trace（脱敏），含用户原始请求、模型决策、工具入参出参，可用于 Agent 训练 / 评测。',
      size: '85 MB',
      format: 'jsonl',
      license: 'Apache-2.0',
      tags: ['Agent', '工具调用', '训练数据'],
      pricing: 'paid',
      price: 49,
    },
  ],
}

const TOOLS_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: 'GGUF Quantization Helper',
      tagline: '一行命令把 HuggingFace 权重转为多种 GGUF 量化',
      description: '把繁琐的 llama.cpp 量化流程封装为命令行：自动下载、转换、量化、上传到 HF。支持 Q4/Q5/Q6/Q8 多种格式。',
      url: 'https://github.com/example/gguf-helper',
      category: 'developer-tools',
      tags: ['CLI', '量化', 'GGUF', '工具'],
      pricing: 'free',
    },
  ],
  tester_beta: [
    {
      name: 'RAG Eval Studio',
      tagline: '可视化 RAG 评测看板',
      description: 'Web 界面查看 RAGAS 评测结果，对比多版本检索 + 生成的表现，支持 GoldenSet 管理与人工标注。',
      url: 'https://github.com/example/rag-eval-studio',
      category: 'analytics',
      tags: ['RAG', '评测', '可视化'],
      pricing: 'freemium',
      price: 9.9,
    },
  ],
  tester_gamma: [
    {
      name: 'MCP Bridge for OpenAI',
      tagline: '让任何 OpenAI 兼容 API 用上 MCP 工具',
      description: '一个轻量桥接器：本地启动后暴露 OpenAI Function-Calling 接口，自动把工具调用路由到任意 MCP 服务器。',
      url: 'https://github.com/example/mcp-openai-bridge',
      category: 'developer-tools',
      tags: ['MCP', 'OpenAI', 'Agent', '桥接'],
      pricing: 'free',
    },
  ],
}

const SKILLS_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: '量化方案选型助手',
      description: '给一个模型 + 目标硬件，给出推荐的量化方案（GGUF / AWQ / GPTQ）与预期性能。',
      category: 'developer',
      prompt: '你是一个 LLM 推理优化专家。当用户给出模型规模和显存大小时，按以下结构输出：\\n1. 推荐方案\\n2. 预期显存\\n3. 预期 tok/s\\n4. 主要 trade-off\\n5. 一行命令示例。',
      examples: ['Llama-3-70B 在 24GB 显卡上跑什么量化最好？', 'Qwen2.5-7B 想跑在 8GB 笔记本上'],
      tags: ['量化', 'LLM', '推理优化'],
    },
  ],
  tester_beta: [
    {
      name: 'RAGAS 评测脚本生成',
      description: '根据用户描述的检索 + 生成系统，生成可直接运行的 RAGAS 评测 Python 脚本。',
      category: 'data-science',
      prompt: '你是 RAG 评测专家。读取用户的系统描述与 GoldenSet 字段格式，输出完整可运行的 ragas evaluate 脚本，包含 Faithfulness / AnswerRelevancy / ContextPrecision 三项。',
      examples: ['我用 LangChain + Chroma，怎么评测？'],
      tags: ['RAG', '评测', 'RAGAS', 'Python'],
    },
  ],
  tester_gamma: [
    {
      name: 'MCP Server 脚手架生成',
      description: '描述你想暴露给模型的能力，自动生成 TypeScript MCP Server 模板（含工具/资源/Prompt）。',
      category: 'developer',
      prompt: '你是 MCP 开发专家。根据用户描述生成完整 TS 项目：含 package.json、tsconfig、src/index.ts，使用 @modelcontextprotocol/sdk。每个工具有 zod schema 校验。',
      examples: ['我想做一个把本地 SQLite 暴露给模型的 MCP 服务'],
      tags: ['MCP', 'TypeScript', '脚手架'],
    },
  ],
}

const MCP_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: 'Local LLM Inference MCP',
      description: '把本地 llama.cpp / Ollama 暴露为标准 MCP 服务，任何 MCP 客户端都能直接调用本地模型。',
      url: 'https://github.com/example/local-llm-mcp',
      capabilities: ['tools', 'resources'],
      tags: ['MCP', '本地推理', 'Ollama'],
    },
  ],
  tester_beta: [
    {
      name: 'Vector DB MCP',
      description: '统一封装 Chroma / Qdrant / Weaviate 三大向量库的检索接口为 MCP 工具，配置文件切换后端。',
      url: 'https://github.com/example/vector-db-mcp',
      capabilities: ['tools'],
      tags: ['MCP', '向量库', 'RAG'],
    },
  ],
  tester_gamma: [
    {
      name: 'GitHub Ops MCP',
      description: 'Issue / PR / Workflow / Code Search 全套 GitHub 操作暴露为 MCP。Cursor 直接 @github 使用。',
      url: 'https://github.com/example/github-ops-mcp',
      capabilities: ['tools', 'resources', 'prompts'],
      tags: ['MCP', 'GitHub', 'DevOps'],
    },
  ],
}

const IDEAS_BY_ACCOUNT = {
  tester_alpha: [
    {
      name: '本地推理性能仪表盘',
      tagline: '一眼看清你本机所有模型的吞吐 / 显存 / 温度',
      description: '一个 Gradio 应用：扫描本地 ollama / vLLM / llama.cpp 进程，实时展示 token 速度、显存、GPU 温度等指标，并给出量化建议。',
      category: '开发者工具',
      tags: ['监控', 'LLM', 'Gradio'],
      sdk: 'GRADIO',
      appMode: 'EXTERNAL',
      externalUrl: 'https://example-local-llm-dashboard.example.com',
      hardware: 'CPU + GPU (any)',
      license: 'MIT',
      introHeading: '把本地 LLM 监控做成一个看板',
      introParagraphs: [
        '当你同时跑 ollama / vLLM / llama.cpp 时，很难一眼看清谁在吃显存、谁在掉速。',
        '这个应用扫描进程和 nvidia-smi，按模型聚合指标，并根据负载给出量化或上下文窗口的调整建议。',
      ],
    },
  ],
  tester_beta: [
    {
      name: 'RAG 答案可信度热力图',
      tagline: '把模型回答的每一句话与上下文逐句对齐打分',
      description: 'Streamlit 应用：贴入检索结果 + 模型回答，用 LLM-as-Judge 给每一句话标注「上下文支持度」，并用色带可视化。',
      category: 'RAG',
      tags: ['RAG', '评测', 'Streamlit'],
      sdk: 'STREAMLIT',
      appMode: 'EXTERNAL',
      externalUrl: 'https://example-rag-trust.example.com',
      hardware: 'CPU only',
      license: 'Apache-2.0',
      introHeading: '让你能逐句质疑 RAG 的回答',
      introParagraphs: [
        '业务方常问：「这句话是哪里来的？」',
        '本应用通过 LLM-as-Judge 给每一句话标出「上下文支持度」，颜色越深表示越可信，无依据的句子会被亮黄色高亮。',
      ],
    },
  ],
  tester_gamma: [
    {
      name: 'MCP Studio',
      tagline: '可视化调试 MCP 服务器',
      description: '连接任意 MCP 服务器，查看暴露的工具/资源/Prompt，逐个调用并查看完整请求/响应日志，支持保存为测试用例。',
      category: '开发者工具',
      tags: ['MCP', '调试', 'DevTool'],
      sdk: 'DOCKER',
      appMode: 'EXTERNAL',
      externalUrl: 'https://example-mcp-studio.example.com',
      hardware: 'CPU only',
      license: 'MIT',
      introHeading: 'MCP 协议的「Postman」',
      introParagraphs: [
        '调试 MCP 服务器一直是个痛点：没有可视化客户端，每次都得手撕 stdio。',
        'MCP Studio 提供 Tree 视图浏览所有能力、表单式工具调用、完整 trace 日志，还可以把请求保存成回归测试。',
      ],
    },
  ],
}

// ───────── 商单服务（Service）：每账号 ≥ 1 条真实条目 ─────────
const SERVICES_BY_ACCOUNT = {
  tester_beta: [
    {
      title: 'RAG 检索质量诊断与重排序方案落地',
      description:
`> 适合：已经上线 RAG 应用、但用户反馈「答非所问 / 漏掉关键信息」的团队。

## 我会做什么

1. **诊断阶段（3 个工作日）**
   - 走查你当前的 chunk 策略 / Embedding 模型 / 检索 topK 设置
   - 用你提供的 50 条真实问题跑 RAGAS：Faithfulness / Context Recall / Answer Relevancy
   - 输出量化诊断报告，定位主要漏斗

2. **方案阶段（2 个工作日）**
   - 给出针对性的优化方案：换 Embedding、加重排序 (bge-reranker / Cohere Rerank)、混合检索 (BM25 + 向量) 等
   - 把方案做成可直接合并的 PR 草稿（LangChain / LlamaIndex / 自研框架均可）

3. **验收阶段**
   - 重跑 RAGAS，承诺三项指标至少各提升 8 个百分点
   - 提交一份 GoldenSet (200 题) 用于后续回归

## 不做什么

- 不做 GPU 推理优化（请看广场里 Alpha 同学的 Tools）
- 不做前端 UI 改造
- 不接对接外部数据爬取`,
      category: 'consulting',
      price: 4800,
      tags: ['RAG', '咨询', '评测', '检索'],
      responseTime: '4 小时内',
    },
  ],
  tester_gamma: [
    {
      title: 'MCP Server 定制开发（含部署文档）',
      description:
`把你现有的内部接口 / 数据库 / SaaS 工具封装成符合 MCP 协议的服务，让 Claude / Cursor / GPT-4 直接调用。

## 交付物

- 一个开源协议 (MIT) 的 TypeScript / Python MCP Server 仓库
- 完整工具 / 资源 / Prompt 三类能力（按你的需求最多 8 个 tools）
- 单元测试覆盖率 ≥ 80%
- Dockerfile + docker-compose
- README + 接入 Claude Desktop / Cursor 的图文教程
- 一次半小时的视频走读

## 适用场景示例

- 把内部 GitLab / Jira 暴露给团队的 Cursor
- 把生产数据库（只读副本）暴露给客服 AI
- 把企业知识库 (Confluence / Notion) 接到 Claude

## 流程

1. 30 分钟需求沟通（免费）
2. 出具技术方案 + 报价（不超过 1 工作日）
3. 开发 + 联调（7~10 工作日，看复杂度）
4. 验收 + 一周质保

> 价格为起步价，复杂场景按工时另议。`,
      category: 'development',
      price: 6800,
      tags: ['MCP', '开发', 'Agent', 'TypeScript'],
      responseTime: '2 小时内',
    },
  ],
}

// ───────── HTTP 辅助 ─────────
async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const url = `${API}${path}`
  const opts = {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  }
  if (body !== undefined) opts.body = JSON.stringify(body)
  const res = await fetch(url, opts)
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = text }
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status} ${typeof json === 'string' ? json : JSON.stringify(json)}`)
  }
  return json
}

async function loginPassword(username, password) {
  const r = await api('/auth/login', { method: 'POST', body: { method: 'password', username, password } })
  return { token: r.accessToken, user: r.user }
}

// ───────── 下载素材到本地，记录到 Upload 表，返回 /uploads/... URL ─────────
async function downloadCovers() {
  await mkdir(UPLOAD_DIR, { recursive: true })
  const urls = []
  for (let i = 0; i < COVER_SOURCES.length; i++) {
    const src = COVER_SOURCES[i]
    const dst = join(UPLOAD_DIR, `cover-${i}.jpg`)
    try {
      const buf = await fetch(src).then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.arrayBuffer()
      })
      await writeFile(dst, Buffer.from(buf))
      urls.push(`/uploads/seed-test/cover-${i}.jpg`)
    } catch (e) {
      console.warn(`  ! cover ${i} 下载失败: ${e.message}，使用占位 URL`)
      urls.push(null)
    }
  }
  return urls
}

// ───────── 主流程 ─────────
async function ensureTestAccount(spec) {
  const passwordHash = await argon2.hash(TEST_PASSWORD)
  const user = await prisma.user.upsert({
    where: { username: spec.username },
    update: {
      nickname: spec.nickname,
      role: spec.role,
      bio: spec.bio,
      headline: spec.headline,
      tags: spec.tags,
      passwordHash,
      deletedAt: null,
    },
    create: {
      username: spec.username,
      nickname: spec.nickname,
      role: spec.role,
      bio: spec.bio,
      headline: spec.headline,
      tags: spec.tags,
      passwordHash,
      wallet: { create: {} },
    },
  })
  return user
}

async function ensureAdminAccount() {
  const existing = await prisma.user.findUnique({ where: { username: ADMIN_USERNAME } })
  if (existing && existing.role === 'ADMIN') return existing
  const passwordHash = await argon2.hash(ADMIN_PASSWORD)
  return prisma.user.upsert({
    where: { username: ADMIN_USERNAME },
    update: { role: 'ADMIN', passwordHash, deletedAt: null },
    create: { username: ADMIN_USERNAME, nickname: 'Admin', role: 'ADMIN', passwordHash, wallet: { create: {} } },
  })
}

async function main() {
  console.log('==> 准备测试账号 ...')
  const users = []
  for (const spec of TEST_ACCOUNTS) {
    const u = await ensureTestAccount(spec)
    users.push(u)
    console.log(`   - ${u.username} (${u.id}) [${u.role}]`)
  }

  console.log('==> 准备 admin ...')
  await ensureAdminAccount()

  console.log('==> 下载真实封面 ...')
  const covers = await downloadCovers()
  // 同时写入 Upload 表（以第一个测试账号作为 owner），便于前端引用
  for (let i = 0; i < covers.length; i++) {
    if (!covers[i]) continue
    const url = covers[i]
    const fullPath = join(UPLOAD_DIR, `cover-${i}.jpg`)
    const st = await stat(fullPath).catch(() => null)
    const key = `seed-test/cover-${i}.jpg`
    await prisma.upload.upsert({
      where: { key },
      update: { url, mimeType: 'image/jpeg', size: st?.size || 0 },
      create: {
        ownerId: users[0].id,
        url,
        key,
        mimeType: 'image/jpeg',
        size: st?.size || 0,
      },
    })
  }
  console.log(`   下载完成: ${covers.filter(Boolean).length}/${covers.length}`)

  console.log('==> 用户登录，准备提交内容 ...')
  const sessions = {}
  for (const u of users) {
    const s = await loginPassword(u.username, TEST_PASSWORD)
    sessions[u.username] = s.token
    console.log(`   - ${u.username} 登录成功`)
  }

  console.log('==> admin 登录 ...')
  const adminSession = await loginPassword(ADMIN_USERNAME, ADMIN_PASSWORD)
  console.log('   admin OK')

  // 用于汇总并审核
  const pending = { post: [], model: [], dataset: [], tool: [], skill: [], mcp: [], idea: [], service: [] }

  let coverIdx = 0
  const nextCover = () => {
    for (let tries = 0; tries < covers.length; tries++) {
      const c = covers[(coverIdx + tries) % covers.length]
      if (c) { coverIdx = (coverIdx + tries + 1) % covers.length; return c }
    }
    return null
  }

  // 用 API_PUBLIC_URL 拼接为绝对 URL（schema 要求 cover 是 url）
  const PUBLIC_BASE = process.env.API_PUBLIC_URL || 'http://localhost:4000'
  const absCover = () => {
    const c = nextCover()
    return c ? `${PUBLIC_BASE}${c}` : null
  }

  // ── 提交 Posts ──
  console.log('==> 提交 Posts ...')
  for (const [username, posts] of Object.entries(POSTS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const p of posts) {
      const body = {
        title: p.title,
        contentMarkdown: p.contentMarkdown,
        cover: absCover(),
        tags: p.tags,
        category: p.category,
        type: p.type,
        visibility: 'public',
      }
      const r = await api('/posts', { method: 'POST', token, body })
      pending.post.push({ id: r.id, title: p.title, author: username })
      console.log(`   [post] ${username}: ${p.title}`)
    }
  }

  // ── 提交 Models ──
  console.log('==> 提交 Models ...')
  for (const [username, items] of Object.entries(MODELS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const m of items) {
      const r = await api('/models', { method: 'POST', token, body: m })
      pending.model.push({ id: r.id, title: m.displayName, author: username })
      console.log(`   [model] ${username}: ${m.displayName}`)
    }
  }

  // ── 提交 Datasets ──
  console.log('==> 提交 Datasets ...')
  for (const [username, items] of Object.entries(DATASETS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const d of items) {
      const r = await api('/datasets', { method: 'POST', token, body: d })
      pending.dataset.push({ id: r.id, title: d.name, author: username })
      console.log(`   [dataset] ${username}: ${d.name}`)
    }
  }

  // ── 提交 Tools ──
  console.log('==> 提交 Tools ...')
  for (const [username, items] of Object.entries(TOOLS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const t of items) {
      const r = await api('/tools', { method: 'POST', token, body: t })
      pending.tool.push({ id: r.id, title: t.name, author: username })
      console.log(`   [tool] ${username}: ${t.name}`)
    }
  }

  // ── 提交 Skills ──
  console.log('==> 提交 Skills ...')
  for (const [username, items] of Object.entries(SKILLS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const s of items) {
      const r = await api('/skills', { method: 'POST', token, body: s })
      pending.skill.push({ id: r.id, title: s.name, author: username })
      console.log(`   [skill] ${username}: ${s.name}`)
    }
  }

  // ── 提交 MCP ──
  console.log('==> 提交 MCP Servers ...')
  for (const [username, items] of Object.entries(MCP_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const m of items) {
      const r = await api('/mcp', { method: 'POST', token, body: m })
      pending.mcp.push({ id: r.id, title: m.name, author: username })
      console.log(`   [mcp] ${username}: ${m.name}`)
    }
  }

  // ── 提交 Ideas ──
  console.log('==> 提交 Ideas ...')
  for (const [username, items] of Object.entries(IDEAS_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const idea of items) {
      const body = { ...idea, cover: absCover() }
      const r = await api('/ideas', { method: 'POST', token, body })
      pending.idea.push({ id: r.id, title: idea.name, author: username })
      console.log(`   [idea] ${username}: ${idea.name}`)
    }
  }

  // ── 提交 Services（商单服务）──
  console.log('==> 提交 Services ...')
  for (const [username, items] of Object.entries(SERVICES_BY_ACCOUNT)) {
    const token = sessions[username]
    for (const svc of items) {
      const body = { ...svc, cover: absCover() }
      const r = await api('/services', { method: 'POST', token, body })
      pending.service.push({ id: r.id, title: svc.title, author: username })
      console.log(`   [service] ${username}: ${svc.title}`)
    }
  }

  // ── 后台 admin 审核：全部 approve ──
  console.log('==> Admin 后台审核 ...')
  const adminToken = adminSession.token

  for (const item of pending.post) {
    await api(`/admin/content/posts/${item.id}/review`, { method: 'POST', token: adminToken, body: { action: 'approve' } })
    console.log(`   ✓ approve post: ${item.title}`)
  }
  for (const [type, list] of Object.entries(pending)) {
    if (type === 'post') continue
    for (const item of list) {
      await api(`/admin/content/resources/${type}/${item.id}/review`, { method: 'POST', token: adminToken, body: { action: 'approve' } })
      console.log(`   ✓ approve ${type}: ${item.title}`)
    }
  }

  // ── 验证：匿名拉公开列表 ──
  console.log('==> 验证公开可见 ...')
  const checks = [
    ['/posts?pageSize=50', 'posts'],
    ['/models?pageSize=50', 'models'],
    ['/datasets?pageSize=50', 'datasets'],
    ['/tools?pageSize=50', 'tools'],
    ['/skills?pageSize=50', 'skills'],
    ['/mcp?pageSize=50', 'mcp'],
    ['/ideas?pageSize=50', 'ideas'],
    ['/services?pageSize=50', 'services'],
  ]
  const testNicknames = TEST_ACCOUNTS.map(t => t.nickname)
  for (const [path, label] of checks) {
    const r = await api(path).catch(e => ({ error: e.message }))
    const items = r.items || r.data || (Array.isArray(r) ? r : [])
    const ours = items.filter(it => {
      const a = it.author || it.owner
      if (!a) return false
      return testNicknames.includes(a.nickname) || testNicknames.includes(a.name)
    })
    console.log(`   ${label}: 总=${r.total ?? items.length}, 我们的=${ours.length}`)
  }

  console.log('\\n✅ 完成。')
  console.log(JSON.stringify({
    accounts: TEST_ACCOUNTS.map(t => ({ username: t.username, password: TEST_PASSWORD })),
    pending,
  }, null, 2))
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
