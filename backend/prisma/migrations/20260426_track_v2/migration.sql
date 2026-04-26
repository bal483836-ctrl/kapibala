-- ============================================================
-- 社区埋点 v2.0 数据库迁移脚本
-- 创建 4 张表：TrackEvent / TrackRule / TrackDailyMetric / TrackAlertRule
-- 兼容已有 / 未有的环境，IF NOT EXISTS 保护
-- 使用方式（任选其一）：
--   1) cd backend && npx prisma migrate deploy
--   2) cd backend && npx prisma db push  (开发环境快速同步)
--   3) 直接在 PostgreSQL 中执行本文件: psql $DATABASE_URL -f migration.sql
-- ============================================================

-- ===== TrackEvent: 原始事件流 =====
CREATE TABLE IF NOT EXISTS "TrackEvent" (
    "id"          TEXT PRIMARY KEY,
    "eventName"   TEXT NOT NULL,
    "category"    TEXT NOT NULL,
    "userId"      TEXT,
    "distinctId"  TEXT NOT NULL,
    "sessionId"   TEXT,
    "properties"  JSONB,
    "context"     JSONB,
    "internal"    BOOLEAN NOT NULL DEFAULT false,
    "occurredAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ingestedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "TrackEvent_eventName_occurredAt_idx"  ON "TrackEvent" ("eventName", "occurredAt");
CREATE INDEX IF NOT EXISTS "TrackEvent_category_occurredAt_idx"   ON "TrackEvent" ("category", "occurredAt");
CREATE INDEX IF NOT EXISTS "TrackEvent_userId_occurredAt_idx"     ON "TrackEvent" ("userId", "occurredAt");
CREATE INDEX IF NOT EXISTS "TrackEvent_distinctId_occurredAt_idx" ON "TrackEvent" ("distinctId", "occurredAt");
CREATE INDEX IF NOT EXISTS "TrackEvent_occurredAt_idx"            ON "TrackEvent" ("occurredAt");

-- 外键（仅在 User 表存在时生效）
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'User')
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.table_constraints
       WHERE constraint_name = 'TrackEvent_userId_fkey'
     ) THEN
    ALTER TABLE "TrackEvent"
      ADD CONSTRAINT "TrackEvent_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ===== TrackRule: 采集规则 =====
CREATE TABLE IF NOT EXISTS "TrackRule" (
    "id"            TEXT PRIMARY KEY,
    "eventName"     TEXT NOT NULL UNIQUE,
    "category"      TEXT NOT NULL,
    "enabled"       BOOLEAN NOT NULL DEFAULT true,
    "sampleRate"    DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "retentionDays" INTEGER NOT NULL DEFAULT 90,
    "description"   TEXT NOT NULL DEFAULT '',
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL
);

CREATE INDEX IF NOT EXISTS "TrackRule_category_idx" ON "TrackRule" ("category");
CREATE INDEX IF NOT EXISTS "TrackRule_enabled_idx"  ON "TrackRule" ("enabled");

-- ===== TrackDailyMetric: 按日预聚合指标 =====
CREATE TABLE IF NOT EXISTS "TrackDailyMetric" (
    "id"             TEXT PRIMARY KEY,
    "date"           DATE NOT NULL,
    "eventName"      TEXT NOT NULL,
    "category"       TEXT NOT NULL,
    "eventCount"     INTEGER NOT NULL DEFAULT 0,
    "uniqueUsers"    INTEGER NOT NULL DEFAULT 0,
    "uniqueSessions" INTEGER NOT NULL DEFAULT 0,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "TrackDailyMetric_date_eventName_key" ON "TrackDailyMetric" ("date", "eventName");
CREATE INDEX IF NOT EXISTS "TrackDailyMetric_date_idx"           ON "TrackDailyMetric" ("date");
CREATE INDEX IF NOT EXISTS "TrackDailyMetric_category_date_idx"  ON "TrackDailyMetric" ("category", "date");
CREATE INDEX IF NOT EXISTS "TrackDailyMetric_eventName_date_idx" ON "TrackDailyMetric" ("eventName", "date");

-- ===== TrackAlertRule: 告警规则 =====
CREATE TABLE IF NOT EXISTS "TrackAlertRule" (
    "id"              TEXT PRIMARY KEY,
    "name"            TEXT NOT NULL,
    "eventName"       TEXT NOT NULL,
    "windowMin"       INTEGER NOT NULL DEFAULT 60,
    "threshold"       INTEGER NOT NULL,
    "comparator"      TEXT NOT NULL DEFAULT 'gt',
    "enabled"         BOOLEAN NOT NULL DEFAULT true,
    "lastTriggeredAt" TIMESTAMP(3),
    "triggerCount"    INTEGER NOT NULL DEFAULT 0,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL
);

CREATE INDEX IF NOT EXISTS "TrackAlertRule_eventName_idx" ON "TrackAlertRule" ("eventName");
CREATE INDEX IF NOT EXISTS "TrackAlertRule_enabled_idx"   ON "TrackAlertRule" ("enabled");

-- ===== AdminProfile: 后台管理员独立资料 =====
CREATE TABLE IF NOT EXISTS "AdminProfile" (
    "id"          TEXT PRIMARY KEY,
    "adminId"     TEXT NOT NULL UNIQUE,
    "displayName" TEXT NOT NULL DEFAULT '管理员',
    "avatar"      TEXT,
    "bio"         TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL
);
