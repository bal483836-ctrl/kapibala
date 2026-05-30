-- ─────────────────────────────────────────────────────────────────────────────
-- Post / Video 补齐 reward 三件套（rewardsCount / rewardPoints / rewardAmount）。
--
-- 这些列在 schema.prisma 的 model Post / model Video 里早就存在，但仓库历史里
-- 没有任何 migration 把它们加进表，导致 Prisma 在 findMany 时报 P2022
-- "The column `Post.rewardsCount` does not exist in the current database."
-- 进而被 error handler 翻译成 503 "数据库结构尚未同步"。
--
-- 使用 IF NOT EXISTS 保证幂等：对已经按 db push / 手工补列的环境无副作用。
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE "Post"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "Video"
  ADD COLUMN IF NOT EXISTS "rewardsCount" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardPoints" INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
