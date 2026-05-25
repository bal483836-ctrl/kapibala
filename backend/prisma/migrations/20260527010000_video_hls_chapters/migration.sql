-- 视频 HLS 多码率 + 章节
ALTER TABLE "Video"
  ADD COLUMN IF NOT EXISTS "hlsUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "sources" JSONB,
  ADD COLUMN IF NOT EXISTS "chapters" JSONB,
  ADD COLUMN IF NOT EXISTS "transcodingStatus" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS "transcodingError" TEXT;

CREATE INDEX IF NOT EXISTS "Video_transcodingStatus_idx" ON "Video"("transcodingStatus");
