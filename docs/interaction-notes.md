# 前端交互文档关键信息

## 首页
- 导航栏：logo + 首页/人个空间/笔记/广场/广场/AI工具/学习树/视频 + 搜索框 + 登录/注册按钮
- 帖子列表：左侧内容流（标题、作者、标签、点赞/评论/收藏），右侧热榜+标签云
- 点击帖子跳转到帖子详情页

## 搜索框（原型截图）
- 搜索框展开后显示：搜索文章、工具、用户
- 最近搜索分类：文章、模型、工具
- 搜索结果分组：文章（GQA深度解析、RLHF vs DPO）、模型（Chinese LM-7B-Chat、DeepSeek-V2）、工具（Midjourney、Cursor）
- 底部快捷标签：文章/模型/数据集/工具/用户
- 不用浮窗，内嵌在页面中

## 个人空间
- 欢迎语：欢迎回来，Kapy 同学 ✨（带等级图标）
- 副标题：你已经坚持N天，以作大话为准
- 当前时间大字显示：15:15:40
- 快捷入口：ChatGPT、Cursor、Playground、Toolkit、笔记、API管理、钱包
- 待办清单（左下）
- 最近文档（右侧）
- 学习进度（彩色进度条）
- Token消耗趋势图（近7天柱状图）

## 广场 - 模型 Tab
- 顶部 Tab：模型/数据集/技能/MCP/服务市场
- 左侧筛选：分类（Meta/Llama、Qwen/千问、DeepSeek、Mistral、OI/DeepSeek）、许可证（MIT、Apache、其他）、大小范围
- 右上角：上传模型按钮
- 排序：Trending/最新/最多下载
- 模型卡片：名称、作者、标签、下载量、点赞数

## 模型详情页
- 面包屑导航
- 模型名称（大字）+ 标签（Text Generation、NLP等）
- 作者信息 + 关注按钮
- 模型介绍（Markdown渲染）
- 核心特性（bullet list）
- 性能基准表格
- 使用方法
- API调用
- 右侧：Downloads last month（大数字）、Model Info（格式/参数量/上下文/架构）、Inference Providers、Model Tree

## 数据集 Tab
- 左侧筛选：任务类型、格式、语言、大小
- 数据集卡片：名称、作者、标签、下载量

## 数据集详情
- 数据集名称 + 标签
- 数据集介绍
- 数据统计表格（条数/平均序列长度/平均回复长度/质量/格式）
- 领域分布（bullet list）
- 右侧：Downloads last month、Dataset Info（格式/条数/语言/许可证）、字段说明

## Skills Tab
- 卡片列表：名称、星数、标签（RAG等）、描述、发布日期

## Skills 详情
- 名称 + 标签
- package.json信息（右侧）
- 安装命令
- related imports.ts
- 描述/核心功能/快速开始

## MCP Tab
- 卡片列表：名称、描述、标签

## MCP 详情
- 类似Skills详情
