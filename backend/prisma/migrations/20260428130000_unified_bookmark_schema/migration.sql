-- Align the database with the unified bookmark schema used by the runtime code.
-- This migration is intentionally defensive because some environments may already
-- have part of the bookmark-folder schema after manual development updates.

CREATE TABLE IF NOT EXISTS "BookmarkFolder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT DEFAULT '',
    "icon" TEXT DEFAULT '📁',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookmarkFolder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BookmarkFolder_userId_idx" ON "BookmarkFolder"("userId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BookmarkFolder_userId_fkey'
    ) THEN
        ALTER TABLE "BookmarkFolder"
            ADD CONSTRAINT "BookmarkFolder_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

ALTER TABLE "Bookmark" ADD COLUMN IF NOT EXISTS "targetType" TEXT;
ALTER TABLE "Bookmark" ADD COLUMN IF NOT EXISTS "targetId" TEXT;
ALTER TABLE "Bookmark" ADD COLUMN IF NOT EXISTS "targetTitle" TEXT;
ALTER TABLE "Bookmark" ADD COLUMN IF NOT EXISTS "targetCover" TEXT;

UPDATE "Bookmark" SET "targetType" = 'post' WHERE "targetType" IS NULL;
UPDATE "Bookmark" SET "targetId" = "postId" WHERE "targetId" IS NULL AND "postId" IS NOT NULL;
UPDATE "Bookmark" SET "targetId" = "id" WHERE "targetId" IS NULL;

ALTER TABLE "Bookmark" ALTER COLUMN "targetType" SET NOT NULL;
ALTER TABLE "Bookmark" ALTER COLUMN "targetId" SET NOT NULL;
ALTER TABLE "Bookmark" ALTER COLUMN "postId" DROP NOT NULL;

DROP INDEX IF EXISTS "Bookmark_userId_postId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Bookmark_userId_targetType_targetId_key" ON "Bookmark"("userId", "targetType", "targetId");
CREATE INDEX IF NOT EXISTS "Bookmark_userId_createdAt_idx" ON "Bookmark"("userId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'Bookmark_folderId_fkey'
    ) THEN
        ALTER TABLE "Bookmark"
            ADD CONSTRAINT "Bookmark_folderId_fkey"
            FOREIGN KEY ("folderId") REFERENCES "BookmarkFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
