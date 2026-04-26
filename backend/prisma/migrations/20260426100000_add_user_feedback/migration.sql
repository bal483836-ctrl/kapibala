-- CreateTable: UserFeedback（用户反馈/社区共建）
CREATE TABLE "UserFeedback" (
    "id"        TEXT NOT NULL,
    "authorId"  TEXT,
    "category"  TEXT NOT NULL DEFAULT 'feature',
    "content"   TEXT NOT NULL,
    "status"    TEXT NOT NULL DEFAULT 'pending',
    "adminNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserFeedback_authorId_createdAt_idx" ON "UserFeedback"("authorId", "createdAt");
CREATE INDEX "UserFeedback_status_createdAt_idx" ON "UserFeedback"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "UserFeedback"
    ADD CONSTRAINT "UserFeedback_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
