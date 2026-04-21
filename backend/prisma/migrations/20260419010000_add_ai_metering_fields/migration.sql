-- Extend AiUsage for commercial metering and auditing
ALTER TABLE "AiUsage"
  ADD COLUMN IF NOT EXISTS "totalTokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "requestChars" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "responseChars" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "latencyMs" INTEGER,
  ADD COLUMN IF NOT EXISTS "source" TEXT,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'success',
  ADD COLUMN IF NOT EXISTS "errorMessage" TEXT,
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

CREATE INDEX IF NOT EXISTS "ApiKey_userId_provider_enabled_idx" ON "ApiKey"("userId", "provider", "enabled");
CREATE INDEX IF NOT EXISTS "AiUsage_userId_provider_createdAt_idx" ON "AiUsage"("userId", "provider", "createdAt");
CREATE INDEX IF NOT EXISTS "AiUsage_userId_scene_createdAt_idx" ON "AiUsage"("userId", "scene", "createdAt");
CREATE INDEX IF NOT EXISTS "AiUsage_status_createdAt_idx" ON "AiUsage"("status", "createdAt");
