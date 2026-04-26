-- Add status field to Tool table
ALTER TABLE "Tool" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'pending';

-- Create index on status
CREATE INDEX IF NOT EXISTS "Tool_status_idx" ON "Tool"("status");

-- Create ToolTutorial table
CREATE TABLE IF NOT EXISTS "ToolTutorial" (
    "id" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolTutorial_pkey" PRIMARY KEY ("id")
);

-- Create unique constraint
ALTER TABLE "ToolTutorial" ADD CONSTRAINT "ToolTutorial_toolId_sourceType_sourceId_key" UNIQUE ("toolId", "sourceType", "sourceId");

-- Create index
CREATE INDEX IF NOT EXISTS "ToolTutorial_toolId_idx" ON "ToolTutorial"("toolId");

-- Add foreign key
ALTER TABLE "ToolTutorial" ADD CONSTRAINT "ToolTutorial_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;
