import { getRoutingConfigSummary, listAvailableModels, recommendRouteForTask, routeGhostResult } from '../src/services/ai.js'

async function main() {
  const summary = getRoutingConfigSummary()
  const models = listAvailableModels()
  const simple = recommendRouteForTask('请帮我续写一句话', 'ghost')
  const complex = recommendRouteForTask('请为一个支持支付、消息、笔记与学习系统的前后端分离项目做完整架构规划，并给出数据库设计建议。', 'chat')
  const ghost = await routeGhostResult('今天我们开始设计新的笔记系统，', '它需要兼顾AI补全和结构化整理。')

  console.log(JSON.stringify({ summary, models, simple, complex, ghost }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
