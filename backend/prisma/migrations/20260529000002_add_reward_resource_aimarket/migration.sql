-- ─────────────────────────────────────────────────────────────────────────────
-- 补齐资源类模型 (Model/Dataset/Tool/Skill/McpServer) 缺失的 reward 三件套，
-- 以及 AiMarketModel 缺失的 modelType / inputPriceCny / outputPriceCny /
-- platformFeeRate 列。
--
-- 这些列在 schema.prisma 里都已经声明，但仓库历史里没有任何 migration 把它们
-- ADD COLUMN 进表，导致 Prisma findMany / create 时 P2022。已被 503 error handler
-- 翻译成「数据库结构尚未同步」。
--
-- 全部 IF NOT EXISTS，对已经手工补过列的环境无副作用。
-- ─────────────────────────────────────────────────────────────────────────────

-- Model
ALTER TABLE "Model"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Dataset
ALTER TABLE "Dataset"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Tool
ALTER TABLE "Tool"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Skill
ALTER TABLE "Skill"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- McpServer
ALTER TABLE "McpServer"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AiMarketModel: 4 个真实定价 / 类型相关字段
ALTER TABLE "AiMarketModel"
  ADD COLUMN IF NOT EXISTS "modelType"       TEXT             NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "inputPriceCny"   DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "outputPriceCny"  DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "platformFeeRate" DOUBLE PRECISION NOT NULL DEFAULT 0.03;
