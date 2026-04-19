-- API 管理：扩展 API Key 字段并新增用户级 API 配置表
ALTER TABLE "ApiKey"
  ADD COLUMN "groupName" TEXT,
  ADD COLUMN "unlimitedQuota" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "rateLimitPerMin" INTEGER,
  ADD COLUMN "balanceUsd" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "lastUsedAt" TIMESTAMP(3),
  ADD COLUMN "lastErrorMessage" TEXT,
  ADD COLUMN "metadata" JSONB;

CREATE TABLE "ApiConfig" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "quotaEnabled" BOOLEAN NOT NULL DEFAULT true,
  "dailyLimitTokens" BIGINT NOT NULL DEFAULT 50000,
  "monthlyLimitTokens" BIGINT NOT NULL DEFAULT 500000,
  "alertThresholds" INTEGER[] NOT NULL DEFAULT ARRAY[80,90]::INTEGER[],
  "notifyInApp" BOOLEAN NOT NULL DEFAULT true,
  "notifyEmail" BOOLEAN NOT NULL DEFAULT false,
  "notifyWebhook" BOOLEAN NOT NULL DEFAULT false,
  "webhookUrl" TEXT,
  "routeConfigs" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ApiConfig_userId_key" ON "ApiConfig"("userId");
ALTER TABLE "ApiConfig" ADD CONSTRAINT "ApiConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
