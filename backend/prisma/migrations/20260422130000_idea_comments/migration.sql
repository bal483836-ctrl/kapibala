-- Idea 评论：增加评论计数字段 + IdeaComment / IdeaCommentLike 表
ALTER TABLE "Idea"
  ADD COLUMN "commentsCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "IdeaComment" (
  "id"         TEXT NOT NULL,
  "ideaId"     TEXT NOT NULL,
  "authorId"   TEXT NOT NULL,
  "parentId"   TEXT,
  "content"    TEXT NOT NULL,
  "likesCount" INTEGER NOT NULL DEFAULT 0,
  "deletedAt"  TIMESTAMP(3),
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"  TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IdeaComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IdeaComment_ideaId_createdAt_idx" ON "IdeaComment"("ideaId", "createdAt");
CREATE INDEX "IdeaComment_authorId_idx" ON "IdeaComment"("authorId");

ALTER TABLE "IdeaComment"
  ADD CONSTRAINT "IdeaComment_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "IdeaComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "IdeaComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "IdeaComment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "IdeaCommentLike" (
  "id"        TEXT NOT NULL,
  "commentId" TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdeaCommentLike_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IdeaCommentLike_commentId_userId_key" ON "IdeaCommentLike"("commentId", "userId");
CREATE INDEX "IdeaCommentLike_userId_idx" ON "IdeaCommentLike"("userId");

ALTER TABLE "IdeaCommentLike"
  ADD CONSTRAINT "IdeaCommentLike_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "IdeaComment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "IdeaCommentLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
