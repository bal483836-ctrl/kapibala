-- 付费专栏完整链路：作者定义订阅方案 + 订阅期续订 + 收入冻结释放

-- 1) Column: 增加作者自定义的订阅方案
ALTER TABLE "Column"
  ADD COLUMN IF NOT EXISTS "subscriptionPlans" JSONB;

-- 2) ColumnSubscription: 记录最近一次付费续订时间，便于风控/审计
ALTER TABLE "ColumnSubscription"
  ADD COLUMN IF NOT EXISTS "lastPaidAt" TIMESTAMP(3);

-- expiresAt 已存在；补一个索引以便定期清理过期订阅
CREATE INDEX IF NOT EXISTS "ColumnSubscription_expiresAt_idx"
  ON "ColumnSubscription"("expiresAt");

-- 3) 付费订阅收入冻结表：付款时计入作者钱包并冻结，freezeUntil 到期后释放
CREATE TABLE IF NOT EXISTS "ColumnSubscriptionPayout" (
  "id"             TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "columnId"       TEXT NOT NULL,
  "sellerId"       TEXT NOT NULL,
  "buyerId"        TEXT NOT NULL,
  "amount"         DECIMAL(14,2) NOT NULL,
  "months"         INTEGER NOT NULL DEFAULT 1,
  "freezeUntil"    TIMESTAMP(3) NOT NULL,
  "status"         TEXT NOT NULL DEFAULT 'frozen',
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt"     TIMESTAMP(3),
  "transactionId"  TEXT,
  CONSTRAINT "ColumnSubscriptionPayout_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ColumnSubscriptionPayout_sellerId_status_freezeUntil_idx"
  ON "ColumnSubscriptionPayout"("sellerId", "status", "freezeUntil");

CREATE INDEX IF NOT EXISTS "ColumnSubscriptionPayout_buyerId_idx"
  ON "ColumnSubscriptionPayout"("buyerId");

CREATE INDEX IF NOT EXISTS "ColumnSubscriptionPayout_columnId_idx"
  ON "ColumnSubscriptionPayout"("columnId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ColumnSubscriptionPayout_subscriptionId_fkey') THEN
    ALTER TABLE "ColumnSubscriptionPayout"
      ADD CONSTRAINT "ColumnSubscriptionPayout_subscriptionId_fkey"
      FOREIGN KEY ("subscriptionId") REFERENCES "ColumnSubscription"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ColumnSubscriptionPayout_columnId_fkey') THEN
    ALTER TABLE "ColumnSubscriptionPayout"
      ADD CONSTRAINT "ColumnSubscriptionPayout_columnId_fkey"
      FOREIGN KEY ("columnId") REFERENCES "Column"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
