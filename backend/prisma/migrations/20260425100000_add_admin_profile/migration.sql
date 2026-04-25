-- CreateTable
-- AdminProfile: 管理员后台展示资料，与社区 User 表完全隔离
-- adminId 对应 User.id（仅用于身份关联），displayName/avatar 独立维护
CREATE TABLE "AdminProfile" (
    "id"          TEXT NOT NULL,
    "adminId"     TEXT NOT NULL,
    "displayName" TEXT NOT NULL DEFAULT '管理员',
    "avatar"      TEXT,
    "bio"         TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminProfile_adminId_key" ON "AdminProfile"("adminId");
