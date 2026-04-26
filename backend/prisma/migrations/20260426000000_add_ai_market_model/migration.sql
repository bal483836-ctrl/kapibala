-- CreateTable
CREATE TABLE "AiMarketModel" (
    "id" TEXT NOT NULL,
    "modelKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "vendor" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "inputPriceText" TEXT NOT NULL DEFAULT '',
    "outputPriceText" TEXT NOT NULL DEFAULT '',
    "contextWindow" TEXT NOT NULL DEFAULT '',
    "latencyText" TEXT NOT NULL DEFAULT '',
    "successRateText" TEXT NOT NULL DEFAULT '',
    "maxOutputText" TEXT NOT NULL DEFAULT '',
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "capabilityTags" JSONB NOT NULL DEFAULT '[]',
    "useCases" JSONB NOT NULL DEFAULT '[]',
    "modalities" JSONB NOT NULL DEFAULT '[]',
    "trainingCutoff" TEXT,
    "rpmLimitText" TEXT,
    "tpmLimitText" TEXT,
    "concurrencyText" TEXT,
    "featureSupportText" TEXT,
    "communityReview" JSONB,
    "status" TEXT NOT NULL DEFAULT 'available',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiMarketModel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiMarketModel_modelKey_key" ON "AiMarketModel"("modelKey");

-- CreateIndex
CREATE INDEX "AiMarketModel_provider_idx" ON "AiMarketModel"("provider");

-- CreateIndex
CREATE INDEX "AiMarketModel_status_idx" ON "AiMarketModel"("status");

-- CreateIndex
CREATE INDEX "AiMarketModel_sortOrder_idx" ON "AiMarketModel"("sortOrder");
