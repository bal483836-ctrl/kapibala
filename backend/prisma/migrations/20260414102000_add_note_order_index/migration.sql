-- AlterTable
ALTER TABLE "Note" ADD COLUMN "orderIndex" INTEGER NOT NULL DEFAULT 0;

-- Backfill existing notes with a stable per-folder sequence ordered by recency
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "ownerId", COALESCE("folderId", '__root__')
      ORDER BY "pinned" DESC, "updatedAt" DESC, "createdAt" DESC
    ) - 1 AS seq
  FROM "Note"
)
UPDATE "Note" n
SET "orderIndex" = ranked.seq
FROM ranked
WHERE n.id = ranked.id;

-- RedefineIndex
DROP INDEX IF EXISTS "Note_ownerId_folderId_updatedAt_idx";
CREATE INDEX "Note_ownerId_folderId_orderIndex_idx" ON "Note"("ownerId", "folderId", "orderIndex");
