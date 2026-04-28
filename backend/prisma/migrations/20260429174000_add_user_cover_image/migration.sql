-- AlterTable
-- The User.coverImage field already exists in prisma/schema.prisma but was not present
-- in the historical migrations. Add it as an idempotent local-development repair
-- so existing databases can be brought back in sync by `prisma migrate deploy`.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "coverImage" TEXT;
