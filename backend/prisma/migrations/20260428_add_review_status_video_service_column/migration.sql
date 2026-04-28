-- Add reviewStatus, reviewNote, publishedWithSuggestion to Video
ALTER TABLE "Video" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Video" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "Video" ADD COLUMN IF NOT EXISTS "publishedWithSuggestion" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "Video_reviewStatus_idx" ON "Video"("reviewStatus");

-- Add reviewStatus, reviewNote, publishedWithSuggestion to Service
ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "Service" ADD COLUMN IF NOT EXISTS "publishedWithSuggestion" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "Service_reviewStatus_idx" ON "Service"("reviewStatus");

-- Add reviewStatus, reviewNote, publishedWithSuggestion to Column
ALTER TABLE "Column" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Column" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "Column" ADD COLUMN IF NOT EXISTS "publishedWithSuggestion" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "Column_reviewStatus_idx" ON "Column"("reviewStatus");
