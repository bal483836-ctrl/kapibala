-- 补齐打赏相关三列：rewardsCount / rewardPoints / rewardAmount
-- 原仓库 schema.prisma 给以下模型都加了这三列，但漏写了对应的 migration，
-- 导致 prisma client 期望的列在数据库里不存在，post.create / model.create 等会报 P2022。
-- 适用表（不含 Idea，因为它已在 20260422125000_create_idea 中带这三列被创建）：
--   Post、Model、Dataset、Tool、Skill、McpServer、Video、Service
-- 全部使用 IF NOT EXISTS 保证幂等。

-- Post
ALTER TABLE "Post"      ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Post"      ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Post"      ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Model
ALTER TABLE "Model"     ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Model"     ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Model"     ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Dataset
ALTER TABLE "Dataset"   ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Dataset"   ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Dataset"   ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Tool
ALTER TABLE "Tool"      ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Tool"      ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Tool"      ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Skill
ALTER TABLE "Skill"     ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Skill"     ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Skill"     ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- McpServer
ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "McpServer" ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Video
ALTER TABLE "Video"     ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Video"     ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Video"     ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Service
ALTER TABLE "Service"   ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Service"   ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0;
ALTER TABLE "Service"   ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
