-- 学习树：保存多轮对话总结，作为后续每个节点生成内容的上下文
ALTER TABLE "LearnTrack"
  ADD COLUMN IF NOT EXISTS "conversationSummary" TEXT;
