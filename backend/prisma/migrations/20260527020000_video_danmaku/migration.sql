-- 视频弹幕
CREATE TABLE IF NOT EXISTS "Danmaku" (
  "id" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "time" DOUBLE PRECISION NOT NULL,
  "color" TEXT NOT NULL DEFAULT '#ffffff',
  "type" TEXT NOT NULL DEFAULT 'scroll',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Danmaku_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Danmaku_videoId_fkey') THEN
    ALTER TABLE "Danmaku"
      ADD CONSTRAINT "Danmaku_videoId_fkey"
      FOREIGN KEY ("videoId") REFERENCES "Video"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Danmaku_userId_fkey') THEN
    ALTER TABLE "Danmaku"
      ADD CONSTRAINT "Danmaku_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id")
      ON DELETE NO ACTION ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Danmaku_videoId_time_idx" ON "Danmaku"("videoId", "time");
CREATE INDEX IF NOT EXISTS "Danmaku_userId_idx" ON "Danmaku"("userId");
