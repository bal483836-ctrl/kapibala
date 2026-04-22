-- 学习树：保存用户原始目标输入，便于多轮对话、回看与复用
ALTER TABLE "LearnTrack"
  ADD COLUMN "originalPrompt" TEXT;
