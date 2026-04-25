-- AddColumn: Post.reviewStatus, Post.reviewNote, Post.publishedWithSuggestion
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "publishedWithSuggestion" BOOLEAN NOT NULL DEFAULT false;

-- AddColumn: Idea.reviewStatus, Idea.reviewNote, Idea.publishedWithSuggestion
ALTER TABLE "Idea" ADD COLUMN IF NOT EXISTS "reviewStatus" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Idea" ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;
ALTER TABLE "Idea" ADD COLUMN IF NOT EXISTS "publishedWithSuggestion" BOOLEAN NOT NULL DEFAULT false;

-- Index for review status queries
CREATE INDEX IF NOT EXISTS "Post_reviewStatus_idx" ON "Post"("reviewStatus");
CREATE INDEX IF NOT EXISTS "Idea_reviewStatus_idx" ON "Idea"("reviewStatus");
