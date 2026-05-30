-- ─────────────────────────────────────────────────────────────────────────────
-- Baseline migration for Service / ServiceOrder / Column / ColumnSubscription
-- / ResourcePurchase (5 tables + 2 enums). Their original CREATE migrations
-- were never committed to history, so on fresh databases the next migration
-- (20260428_add_review_status_video_service_column) fails with
-- `relation "Service" does not exist` (and Column / ColumnSubscription /
-- ResourcePurchase would fail in 20260527030000 / 20260527040000 likewise).
--
-- Columns that LATER migrations add are intentionally OMITTED so those
-- ALTER TABLE statements still apply cleanly:
--   - Service.reviewStatus / reviewNote / publishedWithSuggestion → 20260428_add_review_status_video_service_column (IF NOT EXISTS, safe regardless)
--   - Column.reviewStatus / reviewNote / publishedWithSuggestion  → 同上
--   - Column.subscriptionPlans                                     → 20260527030000_column_paid_subscription
--   - ColumnSubscription.lastPaidAt                                → 20260527030000_column_paid_subscription
--   - ResourcePurchase.sellerId / transactionId                    → 20260527040000_resource_pricing_and_purchase
--
-- All CREATE statements use IF NOT EXISTS so re-applying on a populated DB
-- (e.g. a workstation that already created these tables out-of-band) is safe.
-- ─────────────────────────────────────────────────────────────────────────────

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "ServiceStatus" AS ENUM ('DRAFT', 'PENDING', 'ACTIVE', 'PAUSED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: Service
CREATE TABLE IF NOT EXISTS "Service" (
  "id"            TEXT NOT NULL,
  "authorId"      TEXT NOT NULL,
  "title"         TEXT NOT NULL,
  "description"   TEXT NOT NULL,
  "category"      TEXT NOT NULL DEFAULT 'other',
  "price"         DECIMAL(10,2) NOT NULL,
  "cover"         TEXT,
  "tags"          TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status"        "ServiceStatus" NOT NULL DEFAULT 'PENDING',
  "rating"        DECIMAL(3,1) NOT NULL DEFAULT 0,
  "reviewsCount"  INTEGER NOT NULL DEFAULT 0,
  "ordersCount"   INTEGER NOT NULL DEFAULT 0,
  "rewardsCount"  INTEGER NOT NULL DEFAULT 0,
  "rewardPoints"  INTEGER NOT NULL DEFAULT 0,
  "rewardAmount"  DECIMAL(14,2) NOT NULL DEFAULT 0,
  "responseTime"  TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Service_authorId_idx"             ON "Service"("authorId");
CREATE INDEX IF NOT EXISTS "Service_status_createdAt_idx"     ON "Service"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Service_category_status_idx"      ON "Service"("category", "status");

DO $$ BEGIN
  ALTER TABLE "Service"
    ADD CONSTRAINT "Service_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: ServiceOrder
CREATE TABLE IF NOT EXISTS "ServiceOrder" (
  "id"          TEXT NOT NULL,
  "serviceId"   TEXT NOT NULL,
  "buyerId"     TEXT NOT NULL,
  "sellerId"    TEXT NOT NULL,
  "amount"      DECIMAL(10,2) NOT NULL,
  "status"      "OrderStatus" NOT NULL DEFAULT 'PENDING',
  "requirement" TEXT,
  "deliverable" TEXT,
  "rating"      INTEGER,
  "review"      TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceOrder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ServiceOrder_buyerId_createdAt_idx"  ON "ServiceOrder"("buyerId", "createdAt");
CREATE INDEX IF NOT EXISTS "ServiceOrder_sellerId_createdAt_idx" ON "ServiceOrder"("sellerId", "createdAt");
CREATE INDEX IF NOT EXISTS "ServiceOrder_status_idx"             ON "ServiceOrder"("status");

DO $$ BEGIN
  ALTER TABLE "ServiceOrder"
    ADD CONSTRAINT "ServiceOrder_serviceId_fkey"
    FOREIGN KEY ("serviceId") REFERENCES "Service"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ServiceOrder"
    ADD CONSTRAINT "ServiceOrder_buyerId_fkey"
    FOREIGN KEY ("buyerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ServiceOrder"
    ADD CONSTRAINT "ServiceOrder_sellerId_fkey"
    FOREIGN KEY ("sellerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: Column
CREATE TABLE IF NOT EXISTS "Column" (
  "id"               TEXT NOT NULL,
  "authorId"         TEXT NOT NULL,
  "title"            TEXT NOT NULL,
  "description"      TEXT,
  "cover"            TEXT,
  "pricing"          TEXT NOT NULL DEFAULT 'free',
  "price"            DECIMAL(10,2) NOT NULL DEFAULT 0,
  "frequency"        TEXT,
  "subscribersCount" INTEGER NOT NULL DEFAULT 0,
  "postsCount"       INTEGER NOT NULL DEFAULT 0,
  "status"           TEXT NOT NULL DEFAULT 'active',
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Column_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Column_authorId_idx" ON "Column"("authorId");

DO $$ BEGIN
  ALTER TABLE "Column"
    ADD CONSTRAINT "Column_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: ColumnSubscription
CREATE TABLE IF NOT EXISTS "ColumnSubscription" (
  "id"        TEXT NOT NULL,
  "columnId"  TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ColumnSubscription_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ColumnSubscription_columnId_userId_key" ON "ColumnSubscription"("columnId", "userId");
CREATE        INDEX IF NOT EXISTS "ColumnSubscription_userId_idx"          ON "ColumnSubscription"("userId");

DO $$ BEGIN
  ALTER TABLE "ColumnSubscription"
    ADD CONSTRAINT "ColumnSubscription_columnId_fkey"
    FOREIGN KEY ("columnId") REFERENCES "Column"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ColumnSubscription"
    ADD CONSTRAINT "ColumnSubscription_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- CreateTable: ResourcePurchase
CREATE TABLE IF NOT EXISTS "ResourcePurchase" (
  "id"           TEXT NOT NULL,
  "userId"       TEXT NOT NULL,
  "resourceId"   TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "amount"       DECIMAL(10,2) NOT NULL,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResourcePurchase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ResourcePurchase_userId_resourceId_resourceType_key" ON "ResourcePurchase"("userId", "resourceId", "resourceType");
CREATE        INDEX IF NOT EXISTS "ResourcePurchase_userId_idx"                          ON "ResourcePurchase"("userId");
CREATE        INDEX IF NOT EXISTS "ResourcePurchase_resourceType_resourceId_idx"         ON "ResourcePurchase"("resourceType", "resourceId");

DO $$ BEGIN
  ALTER TABLE "ResourcePurchase"
    ADD CONSTRAINT "ResourcePurchase_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
