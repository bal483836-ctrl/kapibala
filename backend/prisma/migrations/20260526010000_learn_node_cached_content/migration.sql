-- 学习节点：缓存 AI 生成的学习内容（一次生成、长期复用）
ALTER TABLE "LearnNode"
  ADD COLUMN IF NOT EXISTS "cachedContent" JSONB,
  ADD COLUMN IF NOT EXISTS "cachedContentAt" TIMESTAMP(3);
