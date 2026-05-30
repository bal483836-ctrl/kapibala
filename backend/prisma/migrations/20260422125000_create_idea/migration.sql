-- 修复缺失的初始 Idea 表创建 migration（原仓库漏了这次）。
-- 该 migration 时间戳排在 20260422130000_idea_comments 之前，让下游 ALTER TABLE "Idea" 能找到表。
-- 字段范围：包含 schema.prisma 中 Idea 的全部字段，但排除后续 migration 会单独 ADD 的列：
--   - commentsCount        → 20260422130000_idea_comments
--   - reviewStatus / reviewNote / publishedWithSuggestion → 20260426000000_add_review_status_fields

-- CreateEnum: IdeaStatus
DO $$ BEGIN
  CREATE TYPE "IdeaStatus" AS ENUM ('BUILDING', 'RUNNING', 'PAUSED', 'ERROR', 'STOPPED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum: IdeaAppMode
DO $$ BEGIN
  CREATE TYPE "IdeaAppMode" AS ENUM ('EXTERNAL', 'CONTAINER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum: IdeaBuildStatus
DO $$ BEGIN
  CREATE TYPE "IdeaBuildStatus" AS ENUM ('IDLE', 'QUEUED', 'BUILDING', 'SUCCESS', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateEnum: IdeaSdk
DO $$ BEGIN
  CREATE TYPE "IdeaSdk" AS ENUM ('GRADIO', 'STREAMLIT', 'DOCKER', 'STATIC', 'CUSTOM');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: Idea
CREATE TABLE IF NOT EXISTS "Idea" (
  "id"               TEXT NOT NULL,
  "authorId"         TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "slug"             TEXT NOT NULL,
  "tagline"          TEXT,
  "description"      TEXT NOT NULL,
  "category"         TEXT NOT NULL,
  "tags"             TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status"           "IdeaStatus"      NOT NULL DEFAULT 'BUILDING',
  "sdk"              "IdeaSdk"         NOT NULL DEFAULT 'GRADIO',
  "embedUrl"         TEXT,
  "repoUrl"          TEXT,
  "cover"            TEXT,
  "icon"             TEXT,
  "license"          TEXT,

  -- 介绍部分
  "introHeading"     TEXT,
  "introParagraphs"  TEXT[] DEFAULT ARRAY[]::TEXT[],
  "features"         JSONB,
  "usageSections"    JSONB,

  -- 统计
  "likesCount"       INTEGER NOT NULL DEFAULT 0,
  "viewsCount"       INTEGER NOT NULL DEFAULT 0,
  "forksCount"       INTEGER NOT NULL DEFAULT 0,
  "rewardsCount"     INTEGER NOT NULL DEFAULT 0,
  "rewardPoints"     INTEGER NOT NULL DEFAULT 0,
  "rewardAmount"     DECIMAL(14,2) NOT NULL DEFAULT 0,
  "score"            DOUBLE PRECISION NOT NULL DEFAULT 0,

  -- 硬件配置
  "hardware"         TEXT,

  -- App 运行配置
  "appMode"          "IdeaAppMode"     NOT NULL DEFAULT 'EXTERNAL',
  "externalUrl"      TEXT,
  "containerUrl"     TEXT,
  "buildStatus"      "IdeaBuildStatus" NOT NULL DEFAULT 'IDLE',
  "buildLogs"        TEXT,
  "buildStartedAt"   TIMESTAMP(3),
  "buildFinishedAt"  TIMESTAMP(3),
  "containerPort"    INTEGER,
  "containerEnv"     JSONB,
  "containerId"      TEXT,
  "containerMemory"  INTEGER DEFAULT 512,
  "containerCpu"     DOUBLE PRECISION DEFAULT 1.0,

  -- 代码包
  "codeArchiveUrl"   TEXT,
  "codeSize"         INTEGER,
  "entryFile"        TEXT,
  "runtimeVersion"   TEXT,
  "lastDeployedAt"   TIMESTAMP(3),

  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,
  "publishedAt"      TIMESTAMP(3),

  CONSTRAINT "Idea_pkey" PRIMARY KEY ("id")
);

-- Unique & indexes
CREATE UNIQUE INDEX IF NOT EXISTS "Idea_slug_key"       ON "Idea"("slug");
CREATE INDEX        IF NOT EXISTS "Idea_category_idx"   ON "Idea"("category");
CREATE INDEX        IF NOT EXISTS "Idea_tags_idx"       ON "Idea" USING GIN("tags");
CREATE INDEX        IF NOT EXISTS "Idea_status_idx"     ON "Idea"("status");
CREATE INDEX        IF NOT EXISTS "Idea_authorId_idx"   ON "Idea"("authorId");
CREATE INDEX        IF NOT EXISTS "Idea_slug_idx"       ON "Idea"("slug");
CREATE INDEX        IF NOT EXISTS "Idea_score_idx"      ON "Idea"("score");

-- ForeignKey
DO $$ BEGIN
  ALTER TABLE "Idea"
    ADD CONSTRAINT "Idea_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
