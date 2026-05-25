-- 视频归属专栏 + 视频评论
-- 1) Video 加 columnId / commentsCount
ALTER TABLE "Video"
  ADD COLUMN IF NOT EXISTS "columnId" TEXT,
  ADD COLUMN IF NOT EXISTS "commentsCount" INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Video_columnId_fkey'
  ) THEN
    ALTER TABLE "Video"
      ADD CONSTRAINT "Video_columnId_fkey"
      FOREIGN KEY ("columnId") REFERENCES "Column"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Video_columnId_idx" ON "Video"("columnId");

-- 2) VideoComment 表
CREATE TABLE IF NOT EXISTS "VideoComment" (
  "id" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "parentId" TEXT,
  "content" TEXT NOT NULL,
  "likesCount" INTEGER NOT NULL DEFAULT 0,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VideoComment_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VideoComment_videoId_fkey') THEN
    ALTER TABLE "VideoComment"
      ADD CONSTRAINT "VideoComment_videoId_fkey"
      FOREIGN KEY ("videoId") REFERENCES "Video"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VideoComment_authorId_fkey') THEN
    ALTER TABLE "VideoComment"
      ADD CONSTRAINT "VideoComment_authorId_fkey"
      FOREIGN KEY ("authorId") REFERENCES "User"("id")
      ON DELETE NO ACTION ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VideoComment_parentId_fkey') THEN
    ALTER TABLE "VideoComment"
      ADD CONSTRAINT "VideoComment_parentId_fkey"
      FOREIGN KEY ("parentId") REFERENCES "VideoComment"("id")
      ON DELETE NO ACTION ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "VideoComment_videoId_createdAt_idx" ON "VideoComment"("videoId", "createdAt");
CREATE INDEX IF NOT EXISTS "VideoComment_authorId_idx" ON "VideoComment"("authorId");
