-- 资源付费购买：Model/Dataset/Skill/McpServer/Tool 补 price/pricing 字段
-- ResourcePurchase 表补 sellerId/transactionId 与索引

-- 1) Model
ALTER TABLE "Model"
  ADD COLUMN IF NOT EXISTS "pricing" TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "price" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 2) Dataset
ALTER TABLE "Dataset"
  ADD COLUMN IF NOT EXISTS "pricing" TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "price" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 3) Skill
ALTER TABLE "Skill"
  ADD COLUMN IF NOT EXISTS "pricing" TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "price" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 4) McpServer
ALTER TABLE "McpServer"
  ADD COLUMN IF NOT EXISTS "pricing" TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "price" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 5) Tool（pricing 字段已存在）
ALTER TABLE "Tool"
  ADD COLUMN IF NOT EXISTS "price" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- 6) ResourcePurchase 表扩展
ALTER TABLE "ResourcePurchase"
  ADD COLUMN IF NOT EXISTS "sellerId" TEXT,
  ADD COLUMN IF NOT EXISTS "transactionId" TEXT;

CREATE INDEX IF NOT EXISTS "ResourcePurchase_resourceType_resourceId_idx"
  ON "ResourcePurchase"("resourceType", "resourceId");

CREATE INDEX IF NOT EXISTS "ResourcePurchase_sellerId_idx"
  ON "ResourcePurchase"("sellerId");
