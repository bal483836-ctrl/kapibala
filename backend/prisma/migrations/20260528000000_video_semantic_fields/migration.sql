-- 语义字段：用于学习节点的真实推荐与全站语义检索
ALTER TABLE "Video"
  ADD COLUMN "semanticSummary"     TEXT,
  ADD COLUMN "semanticTopics"      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "semanticGeneratedAt" TIMESTAMP(3),
  ADD COLUMN "semanticModel"       TEXT;

CREATE INDEX "Video_semanticTopics_idx" ON "Video" USING GIN ("semanticTopics");
