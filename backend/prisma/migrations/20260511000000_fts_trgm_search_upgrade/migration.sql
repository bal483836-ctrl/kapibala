-- Full-text search upgrade: pg_trgm + tsvector + SearchClick tracking
-- Enables hybrid search: tsvector ranking (ts_rank) + trigram fuzzy match (similarity)
-- Compatible with Chinese text: pg_trgm creates character-level trigrams for CJK

-- Enable trigram extension
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ===== SearchProjection: add tsvector column =====

ALTER TABLE "SearchProjection" ADD COLUMN IF NOT EXISTS "searchVector" tsvector;

-- Populate existing rows
UPDATE "SearchProjection"
SET "searchVector" =
  setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('simple', coalesce(excerpt, '')), 'B') ||
  setweight(to_tsvector('simple', array_to_string(tags, ' ')), 'C');

-- GIN index for tsvector queries
CREATE INDEX IF NOT EXISTS "SearchProjection_searchVector_idx"
  ON "SearchProjection" USING GIN("searchVector");

-- Trigram indexes for fuzzy Chinese/partial match
CREATE INDEX IF NOT EXISTS "SearchProjection_title_trgm_idx"
  ON "SearchProjection" USING GIN(title gin_trgm_ops);

-- Trigger: keep searchVector in sync on insert/update
CREATE OR REPLACE FUNCTION update_search_projection_vector()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchVector" :=
    setweight(to_tsvector('simple', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW.excerpt, '')), 'B') ||
    setweight(to_tsvector('simple', array_to_string(NEW.tags, ' ')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_search_projection_vector ON "SearchProjection";
CREATE TRIGGER trg_search_projection_vector
  BEFORE INSERT OR UPDATE OF title, excerpt, tags
  ON "SearchProjection"
  FOR EACH ROW EXECUTE FUNCTION update_search_projection_vector();

-- ===== Post: add tsvector column =====

ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "searchVector" tsvector;

UPDATE "Post"
SET "searchVector" =
  setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('simple', coalesce(excerpt, '')), 'B') ||
  setweight(to_tsvector('simple', array_to_string(tags, ' ')), 'C')
WHERE "deletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Post_searchVector_idx"
  ON "Post" USING GIN("searchVector");

CREATE INDEX IF NOT EXISTS "Post_title_trgm_idx"
  ON "Post" USING GIN(title gin_trgm_ops);

CREATE OR REPLACE FUNCTION update_post_search_vector()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."searchVector" :=
    setweight(to_tsvector('simple', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW.excerpt, '')), 'B') ||
    setweight(to_tsvector('simple', array_to_string(NEW.tags, ' ')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_search_vector ON "Post";
CREATE TRIGGER trg_post_search_vector
  BEFORE INSERT OR UPDATE OF title, excerpt, tags
  ON "Post"
  FOR EACH ROW EXECUTE FUNCTION update_post_search_vector();

-- ===== SearchClick: click-through tracking =====

CREATE TABLE IF NOT EXISTS "SearchClick" (
  "id"         TEXT        NOT NULL,
  "query"      TEXT        NOT NULL,
  "resultType" TEXT        NOT NULL,
  "resultId"   TEXT        NOT NULL,
  "position"   INTEGER,
  "userId"     TEXT,
  "sessionId"  TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchClick_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SearchClick_query_idx"    ON "SearchClick"("query");
CREATE INDEX IF NOT EXISTS "SearchClick_userId_idx"   ON "SearchClick"("userId");
CREATE INDEX IF NOT EXISTS "SearchClick_createdAt_idx" ON "SearchClick"("createdAt");
CREATE INDEX IF NOT EXISTS "SearchClick_resultType_resultId_idx" ON "SearchClick"("resultType", "resultId");
