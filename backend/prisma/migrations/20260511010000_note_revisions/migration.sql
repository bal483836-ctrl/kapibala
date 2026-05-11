-- Note version history (revision snapshots)
-- Auto-snapshot taken on significant edits; users can list & restore.

CREATE TABLE IF NOT EXISTS "NoteRevision" (
  "id"              TEXT         NOT NULL,
  "noteId"          TEXT         NOT NULL,
  "ownerId"         TEXT         NOT NULL,
  "title"           TEXT         NOT NULL,
  "contentMarkdown" TEXT         NOT NULL,
  "tags"            TEXT[]       NOT NULL DEFAULT ARRAY[]::TEXT[],
  "wordCount"       INTEGER      NOT NULL DEFAULT 0,
  "reason"          TEXT, -- 'manual' | 'autosave' | 'restore' | 'ai-inline' | 'ai-ghost'
  "diffSize"        INTEGER      NOT NULL DEFAULT 0,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NoteRevision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "NoteRevision_noteId_createdAt_idx"
  ON "NoteRevision"("noteId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "NoteRevision_ownerId_createdAt_idx"
  ON "NoteRevision"("ownerId", "createdAt" DESC);

ALTER TABLE "NoteRevision"
  ADD CONSTRAINT "NoteRevision_noteId_fkey"
  FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NoteRevision"
  ADD CONSTRAINT "NoteRevision_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
