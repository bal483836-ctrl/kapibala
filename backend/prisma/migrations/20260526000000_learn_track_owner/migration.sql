-- 学习路线改为用户独立拥有：加 userId 列（nullable，旧数据保留但不归属任何用户）
ALTER TABLE "LearnTrack"
  ADD COLUMN IF NOT EXISTS "userId" TEXT;

-- 关联约束：用户删除时级联删除其拥有的学习路线
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LearnTrack_userId_fkey'
  ) THEN
    ALTER TABLE "LearnTrack"
      ADD CONSTRAINT "LearnTrack_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 查询性能：用户拿自己的学习路线时常带 orderIndex 排序
CREATE INDEX IF NOT EXISTS "LearnTrack_userId_orderIndex_idx" ON "LearnTrack"("userId", "orderIndex");
