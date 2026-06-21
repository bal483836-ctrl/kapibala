-- 修复迁移历史缺口：Idea 表与其枚举原先经由 `prisma db push` 引入，
-- 但创建它们的迁移从未生成/提交，导致后续 `20260422130000_idea_comments`
-- 等迁移在全新数据库上 `migrate deploy` 时报 `relation "Idea" does not exist`。
-- 本迁移补回 Idea 表及其枚举（SQL 由 `prisma migrate diff` 生成，保证与 schema 一致）。
-- 注意：commentsCount / reviewStatus / reviewNote / publishedWithSuggestion 这几列
-- 由后续迁移负责添加，这里有意不创建，避免重复建列。

-- CreateEnum
CREATE TYPE "IdeaStatus" AS ENUM ('BUILDING', 'RUNNING', 'PAUSED', 'ERROR', 'STOPPED');

-- CreateEnum
CREATE TYPE "IdeaSdk" AS ENUM ('GRADIO', 'STREAMLIT', 'DOCKER', 'STATIC', 'CUSTOM');

-- CreateEnum
CREATE TYPE "IdeaAppMode" AS ENUM ('EXTERNAL', 'CONTAINER');

-- CreateEnum
CREATE TYPE "IdeaBuildStatus" AS ENUM ('IDLE', 'QUEUED', 'BUILDING', 'SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "Idea" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tags" TEXT[],
    "status" "IdeaStatus" NOT NULL DEFAULT 'BUILDING',
    "sdk" "IdeaSdk" NOT NULL DEFAULT 'GRADIO',
    "embedUrl" TEXT,
    "repoUrl" TEXT,
    "cover" TEXT,
    "icon" TEXT,
    "license" TEXT,
    "introHeading" TEXT,
    "introParagraphs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "features" JSONB,
    "usageSections" JSONB,
    "likesCount" INTEGER NOT NULL DEFAULT 0,
    "viewsCount" INTEGER NOT NULL DEFAULT 0,
    "forksCount" INTEGER NOT NULL DEFAULT 0,
    "rewardsCount" INTEGER NOT NULL DEFAULT 0,
    "rewardPoints" INTEGER NOT NULL DEFAULT 0,
    "rewardAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "hardware" TEXT,
    "appMode" "IdeaAppMode" NOT NULL DEFAULT 'EXTERNAL',
    "externalUrl" TEXT,
    "containerUrl" TEXT,
    "buildStatus" "IdeaBuildStatus" NOT NULL DEFAULT 'IDLE',
    "buildLogs" TEXT,
    "buildStartedAt" TIMESTAMP(3),
    "buildFinishedAt" TIMESTAMP(3),
    "containerPort" INTEGER,
    "containerEnv" JSONB,
    "containerId" TEXT,
    "containerMemory" INTEGER DEFAULT 512,
    "containerCpu" DOUBLE PRECISION DEFAULT 1.0,
    "codeArchiveUrl" TEXT,
    "codeSize" INTEGER,
    "entryFile" TEXT,
    "runtimeVersion" TEXT,
    "lastDeployedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "Idea_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Idea_slug_key" ON "Idea"("slug");

-- CreateIndex
CREATE INDEX "Idea_category_idx" ON "Idea"("category");

-- CreateIndex
CREATE INDEX "Idea_tags_idx" ON "Idea" USING GIN ("tags");

-- CreateIndex
CREATE INDEX "Idea_status_idx" ON "Idea"("status");

-- CreateIndex
CREATE INDEX "Idea_authorId_idx" ON "Idea"("authorId");

-- CreateIndex
CREATE INDEX "Idea_slug_idx" ON "Idea"("slug");

-- CreateIndex
CREATE INDEX "Idea_score_idx" ON "Idea"("score");

-- AddForeignKey
ALTER TABLE "Idea" ADD CONSTRAINT "Idea_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
