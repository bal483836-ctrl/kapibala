# kapibala 当前数据库设计解读

**分支基线：** `feature/vue-commercial-rebuild`

这套数据库目前是以 **PostgreSQL + Prisma** 为核心来设计的，整体思路并不是单纯做一个“帖子表 + 用户表”的轻量社区，而是试图同时承载 **社区内容、笔记系统、资源市场、服务交易、私信通知、AI 调用计量、钱包支付** 等多个业务域。因此它本质上是一个 **偏中台化的单库多领域模型**。

## 一、总体设计思路

从 schema 可以看出，这个数据库有几个非常明确的设计原则。

| 设计原则 | 具体体现 | 目的 |
| --- | --- | --- |
| 以用户为核心 | 大多数业务表都通过 `userId` / `authorId` / `ownerId` 关联 `User` | 方便做权限、审计、个人中心与商业化归属 |
| 单库承载多个业务域 | 社区、笔记、学习、资源、交易、钱包、AI 用量都在同一 schema | 降低早期开发复杂度，加快产品迭代 |
| 面向商用的索引预留 | 大量 `@@index`、复合索引、Gin 数组索引 | 为 1000 并发、10000 账号的查询热点做准备 |
| 兼顾灵活性与结构化 | 多处使用 `Json`、`String[]` | 在快速迭代时减少频繁改表 |
| 关注可审计性 | `deletedAt`、`AuditLog`、`Transaction`、`RewardRecord` | 支撑商用运营、追责和对账 |

简单说，它现在不是“按页面建表”，而是按 **领域能力** 在建模。

## 二、核心实体与业务分层

### 1. 用户与认证域

这一层围绕 `User` 展开，是全库的中心。

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `User` | 用户主表 | 用户名、邮箱、手机号唯一；含角色、等级、积分、资料字段 |
| `Identity` | 第三方身份绑定 | 支持 PHONE / EMAIL / WECHAT / QQ / GOOGLE / GITHUB |
| `Session` | Refresh Token 会话 | 保存刷新令牌、设备信息、IP、过期时间 |
| `Follow` | 关注关系 | 用于社交关系与粉丝体系 |

这里的设计是标准的 **账户主表 + 外部身份表 + 会话表** 模式。

`User` 本身既承载账号信息，也承载社区画像信息，例如 `level`、`points`、`tags`、`role`。这说明当前项目没有把“认证账户”和“社区资料”拆成两张表，而是合并在一张主表里。对于 **10000 个账号** 的规模，这样做在当前阶段是可行的，优点是简单、查询少一次 join；缺点是后期如果用户画像字段继续膨胀，`User` 会逐渐变成宽表。

`Identity` 用来做 OAuth / 外部登录绑定，`@@unique([provider, externalId])` 能保证一个外部身份只绑定一个站内用户。`Session` 则明显是在支持 **多设备登录 + Refresh Token 轮换** 的策略，而不是简单把所有状态都压在 JWT 里，这更适合商用项目。

### 2. 社区内容域

这一层主要由 `Post`、`Comment`、`Like`、`Bookmark` 组成。

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `Post` | 帖子/文章主表 | 支持 ARTICLE、VIDEO、QUESTION、ANNOUNCEMENT |
| `Comment` | 评论与回复 | 通过 `parentId` 实现楼中楼 |
| `Like` | 点赞记录 | 可关联帖子或评论 |
| `Bookmark` | 收藏记录 | 支持按用户收藏帖子 |

`Post` 是一个典型的“可发布内容主表”。它不只保存正文，还内建了大量聚合字段，例如 `commentsCount`、`likesCount`、`collectsCount`、`viewsCount`、`rewardsCount`、`rewardAmount`、`score`。这说明当前数据库采用的是 **读优化型设计**：把热点统计直接冗余到主表，减少列表页和详情页的实时聚合压力。

同时它还有 `visibility`、`featured`、`pinned`、`publishedAt`、`deletedAt` 等字段，说明内容治理、排序和软删除都已经在模型层预留。对于商用社区，这是正确方向，因为运营位、草稿/发布、下线审计都会用到。

值得注意的是，`tags` 使用了 `String[]`，并加了 Gin 索引。这意味着标签筛选优先追求实现速度和查询性能，而不是做一张独立 `Tag` 表再走多对多。对 10000 账号规模来说，这种设计在早期是够用的，但如果未来要做更复杂的标签治理、别名合并、标签统计、SEO 页，就可能要进一步拆分。

### 3. 笔记与内容发布联动域

这一块是当前项目比较有特色的部分。

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `NoteFolder` | 笔记文件夹树 | `parentId` 自关联形成层级 |
| `Note` | 用户笔记主表 | 支持文件夹归属、排序、公开状态 |
| `NoteAttachment` | 笔记附件 | 与上传文件关联 |
| `NotePublishLink` | 笔记发布映射 | 将笔记与 `Post` 建立发布关系 |
| `Todo` | 用户待办 | 辅助效率场景 |

`Note` 和 `Post` 并不是一回事。当前设计里，**笔记是私域创作资产，帖子是公域发布载体**。二者通过 `NotePublishLink` 建立映射关系。这是一个相对成熟的内容中台思路：先沉淀知识，再分发成公开内容。

这对商用化有好处，因为以后可以扩展成“一篇笔记发布到多个渠道”或者“私有内容转付费内容”。不过目前 `NotePublishLink` 里 `postId` 被设为 `@unique`，更像是一对一发布关系，因此现在的模型还是 **单笔记 -> 单帖子** 的主路径。

### 4. 资源与知识资产市场域

这里包含 `Model`、`Dataset`、`Tool`、`ToolReview`、`Video`、`Skill`、`McpServer`。

| 表 | 作用 | 特点 |
| --- | --- | --- |
| `Model` | 模型资源 | 参数、上下文、文件与 benchmark 支持 JSON |
| `Dataset` | 数据集资源 | 数据规模、格式、许可等 |
| `Tool` | 工具资源 | 有 `slug`、分类、定价、评论数 |
| `ToolReview` | 工具评论 | 每用户对每工具唯一评价 |
| `Video` | 视频资源 | 播放地址、时长、观看统计 |
| `Skill` | 技能/提示词资产 | 带 examples JSON |
| `McpServer` | MCP 服务资源 | 有 capabilities、状态等字段 |

这一块说明数据库并不只服务于社区发帖，还希望支持 **资源目录 + 交易/打赏 + 内容发现**。这些表普遍都具备：作者归属、标签、统计字段、打赏累计字段。这种统一性很强，说明模型设计是在朝“内容资产化”方向靠拢。

### 5. 学习路径域

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `LearnTrack` | 学习路径/专题 | 有顺序字段 |
| `LearnNode` | 路径节点 | 可树形嵌套 |
| `LearnProgress` | 用户学习进度 | `@@unique([userId, nodeId])` |

这一部分是典型的 **课程地图 + 用户进度** 设计。`LearnNode` 用 `parentId` 做树状结构，说明既能表达线性课程，也能表达知识树。`LearnProgress` 则记录“某用户是否完成某节点”。

对于 10000 个账号，这种建模方式是稳妥的，因为进度表增长虽然快，但访问模式很明确：按用户查询、按节点查询、按完成状态查询，当前索引已覆盖主要路径。

### 6. 钱包、支付与商业化域

这是决定它是否真能走向商用的关键部分。

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `Wallet` | 用户钱包 | 积分、现金余额、冻结金额 |
| `Transaction` | 交易流水 | Topup / Buy / Sell / Reward / Refund / Sub |
| `RewardRecord` | 打赏明细 | 记录发送方、接收方、目标对象 |
| `ApiKey` | 外部模型/API Key 管理 | 配额、限速、余额、启用状态 |
| `ApiConfig` | API 调用策略 | 每日/月度额度、告警阈值、通知方式 |
| `AiUsage` | AI 用量计量 | token、时延、成本、场景、状态 |

这里有几个很重要的信号。

第一，`Wallet` + `Transaction` 是标准的账户余额与流水分离模式，这比“用户表上直接加余额字段”更适合商用，因为可以做审计和对账。

第二，`RewardRecord` 把“打赏行为”和“交易流水”关联起来，同时保留 `targetType + targetId`，意味着系统允许把打赏投向帖子、视频、模型、数据集、技能、MCP、服务等不同对象。这个设计非常灵活。

第三，`ApiKey`、`ApiConfig`、`AiUsage` 说明数据库已经预留了 **AI 商业化计量** 的能力。也就是说，项目不仅考虑了内容社区，还考虑了用户自带 API Key、额度控制、成本追踪和告警。这一点很像真正商用产品，而不是普通 demo。

### 7. 文件、消息与审计域

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `Upload` | 上传文件元数据 | 文件 key 唯一，归属用户 |
| `Notification` | 通知中心 | 已读状态、类型、跳转链接、扩展 metadata |
| `DirectMessage` | 私信 | 双向索引，支持会话查询 |
| `AuditLog` | 审计日志 | 行为人、对象、动作、payload |
| `SearchProjection` | 搜索投影 | 做跨实体检索聚合 |

`Notification` 和 `DirectMessage` 的索引都明显围绕“收件箱”设计，例如 `recipientId + read + createdAt`，这说明作者已经在按高频消息列表场景建索引。

`AuditLog` 是商业项目非常需要但常被忽略的表。虽然现在字段还比较通用，但已经具备最基本的“谁在什么时候对哪个实体做了什么操作”的追踪能力。

`SearchProjection` 则说明项目有意识地把搜索从主业务表中抽离成一个投影层。未来如果要做 Elasticsearch / OpenSearch，同样可以从这张表继续演进。

### 8. 服务交易与订阅域

| 表 | 作用 | 关键点 |
| --- | --- | --- |
| `Service` | 服务商品 | 价格、状态、评分、订单数 |
| `ServiceOrder` | 服务订单 | 买家、卖家、金额、需求、交付物、评价 |
| `Column` | 专栏 | 可定价、可订阅 |
| `ColumnSubscription` | 专栏订阅关系 | 用户-专栏唯一订阅 |
| `ResourcePurchase` | 资源购买记录 | 支持资源类型区分 |

这说明数据库已经从“社区”走到“平台”思路。用户既可以发帖，也可以卖服务、卖专栏订阅、卖资源。对商业化项目来说，这样的模型方向是对的。

不过这里也意味着数据库职责很重，后期订单、支付、结算、退款、佣金这些流程如果继续丰富，可能需要更严格的交易边界与状态机设计。

## 三、表关系的主干结构

如果把当前数据库压缩成主干关系，可以概括成下面这几条线：

| 主线 | 关系 |
| --- | --- |
| 账户主线 | `User -> Identity / Session / Follow / Wallet / ApiKey / ApiConfig` |
| 社区主线 | `User -> Post -> Comment -> Like / Bookmark / RewardRecord / Notification` |
| 笔记主线 | `User -> NoteFolder -> Note -> NoteAttachment -> Upload` |
| 内容发布主线 | `Note -> NotePublishLink -> Post` |
| 学习主线 | `LearnTrack -> LearnNode -> LearnProgress <- User` |
| 交易主线 | `User -> Wallet -> Transaction -> RewardRecord / ServiceOrder / ResourcePurchase / ColumnSubscription` |
| 消息主线 | `User -> Notification / DirectMessage / AuditLog` |
| 搜索主线 | 各业务对象 -> `SearchProjection` |

所以这不是松散堆表，而是有一条比较清晰的中心脉络：

> **以 User 为账户中心，以 Post/Note/Resource/Service 为内容与商品载体，以 Wallet/Transaction/AiUsage 为商业化计量基础，以 Notification/DM/Audit/SearchProjection 为平台级基础设施。**

## 四、为了 1000 并发、10000 账号做了哪些准备

从数据库结构上看，已经做了不少面向商用容量的准备。

| 设计点 | 体现 | 评价 |
| --- | --- | --- |
| 热路径索引 | 大量按 `userId`、`createdAt`、`status`、`read` 建索引 | 正确，尤其适合列表页与收件箱 |
| 复合索引 | 如 `visibility, deletedAt, publishedAt, createdAt` | 有助于首页流和后台筛选 |
| 唯一约束防重 | follow、bookmark、learnProgress、subscription 等均有唯一键 | 有助于幂等和数据一致性 |
| 统计字段冗余 | likesCount、commentsCount、ordersCount 等 | 适合高读场景 |
| JSON 扩展位 | metadata、payload、files、benchmarks、routeConfigs | 便于快速迭代 |
| 软删除 | `deletedAt` 出现在用户、帖子、评论等关键对象 | 有利于审计与恢复 |

也就是说，**从数据库建模角度，它已经不是“玩具结构”**。如果只是支撑 1000 同时在线、10000 账号量级，数据库 schema 本身并不是最弱的一环。

## 五、当前数据库设计的主要问题

如果你是按“商用项目”标准看，现在的数据库设计还有几个值得尽快确认的问题。

| 问题 | 原因 | 对 1000 并发/10000 账号的影响 |
| --- | --- | --- |
| 单库承载业务过多 | 用户、社区、交易、AI 计量、学习、资源都在一个 schema | 早期快，后期边界会变模糊 |
| 多处 `String[]` + `Json` | 灵活但约束弱 | 长期治理、统计分析、数据质量会变难 |
| 计数字段一致性风险 | `likesCount`、`commentsCount` 等靠业务代码维护 | 并发写入下需要更强校验与补偿 |
| 订单/支付状态还偏轻 | `ServiceOrder` 字段够用，但还不算完整交易域模型 | 真正收费上线前需要补退款、售后、对账、争议处理 |
| 缺少更强的数据生命周期设计 | 例如消息归档、审计分区、AI 用量冷热分层 | 数据增长后会影响性能和成本 |
| 搜索投影还较轻 | 有 `SearchProjection`，但未看到全文向量字段本体 | 后续复杂搜索能力可能受限 |

## 六、我的判断

如果只回答一句话：

> **当前数据库设计已经具备商用雏形，而且方向总体是对的；对于 1000 同时在线、10000 个账号，这套 schema 在现阶段是可以工作的。**

但如果按更严格的商业化要求看，它还需要继续补三类能力：

| 类别 | 需要补什么 |
| --- | --- |
| 一致性 | 热点计数字段的并发更新校验、事务边界、补偿任务 |
| 治理性 | 标签规范、JSON 字段治理、历史数据归档、分区与清理策略 |
| 交易性 | 订单状态机、退款售后、财务对账、结算与风控审计 |

## 七、我现在最想向你确认的几个点

为了按你要求继续用“商用项目、1000 并发、10000 账号”的标准往下看，我建议你确认下面几个业务取舍，因为它们会直接影响数据库下一步要不要继续拆分：

| 需要你确认的问题 | 为什么重要 |
| --- | --- |
| 这个项目未来是否真的要上线 **付费交易**，还是只保留打赏？ | 决定 `ServiceOrder / Transaction / Wallet` 是否要进一步金融级强化 |
| 资源标签以后是简单筛选，还是要做完整标签体系？ | 决定 `String[] tags` 是否要升级成独立标签表 |
| 私信和通知预计是轻量使用，还是核心高频功能？ | 决定消息表是否需要会话表、分区、归档策略 |
| AI Key 与 AI 用量计费是平台核心收入之一吗？ | 决定 `ApiKey / AiUsage / ApiConfig` 是否要做更严格的账单模型 |

如果你愿意，我下一步可以继续把这套数据库**画成一张领域关系图**，或者直接从“这套 schema 距离可商用数据库方案还差什么”这个角度，再给你做一版更尖锐的评审。
