-- Add structured metadata support for the message center
ALTER TABLE "Notification"
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

CREATE INDEX IF NOT EXISTS "Notification_userId_type_read_createdAt_idx"
  ON "Notification" ("userId", "type", "read", "createdAt");
