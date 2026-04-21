-- CreateTable
CREATE TABLE "SearchProjection" (
    "id" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "ownerId" TEXT,
    "title" TEXT NOT NULL,
    "excerpt" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visibility" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchProjection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SearchProjection_sourceType_updatedAt_idx" ON "SearchProjection"("sourceType", "updatedAt");

-- CreateIndex
CREATE INDEX "SearchProjection_ownerId_updatedAt_idx" ON "SearchProjection"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "SearchProjection_visibility_updatedAt_idx" ON "SearchProjection"("visibility", "updatedAt");

-- CreateIndex
CREATE INDEX "SearchProjection_tags_idx" ON "SearchProjection" USING GIN ("tags");

-- CreateIndex
CREATE UNIQUE INDEX "SearchProjection_sourceType_sourceId_key" ON "SearchProjection"("sourceType", "sourceId");
