CREATE INDEX IF NOT EXISTS "Post_authorId_deletedAt_idx"
  ON "Post" ("authorId", "deletedAt");

CREATE INDEX IF NOT EXISTS "Post_visibility_deletedAt_publishedAt_createdAt_idx"
  ON "Post" ("visibility", "deletedAt", "publishedAt", "createdAt");

CREATE INDEX IF NOT EXISTS "Post_visibility_deletedAt_score_createdAt_idx"
  ON "Post" ("visibility", "deletedAt", "score", "createdAt");

CREATE INDEX IF NOT EXISTS "LearnProgress_userId_done_idx"
  ON "LearnProgress" ("userId", "done");

CREATE INDEX IF NOT EXISTS "DirectMessage_authorId_recipientId_createdAt_idx"
  ON "DirectMessage" ("authorId", "recipientId", "createdAt");

CREATE INDEX IF NOT EXISTS "DirectMessage_recipientId_authorId_createdAt_idx"
  ON "DirectMessage" ("recipientId", "authorId", "createdAt");

CREATE INDEX IF NOT EXISTS "SearchProjection_sourceType_visibility_updatedAt_idx"
  ON "SearchProjection" ("sourceType", "visibility", "updatedAt");
