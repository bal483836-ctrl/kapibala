-- ============================================================
-- kapibala — PostgreSQL 初始化脚本
-- 在数据库首次创建时执行（docker-entrypoint-initdb.d）
-- ============================================================

-- 启用必要的 PostgreSQL 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";     -- UUID 生成
CREATE EXTENSION IF NOT EXISTS "pg_trgm";       -- 模糊搜索（用于全文检索）
CREATE EXTENSION IF NOT EXISTS "btree_gin";     -- GIN 索引支持 B-tree 操作符
CREATE EXTENSION IF NOT EXISTS "unaccent";      -- 去除重音符号（国际化搜索）

-- 创建全文搜索配置（中英文混合）
-- 注意：中文全文搜索需要 pg_jieba 扩展，此处使用 simple 配置作为基础
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_ts_config WHERE cfgname = 'kapibala_search'
  ) THEN
    CREATE TEXT SEARCH CONFIGURATION kapibala_search (COPY = simple);
    ALTER TEXT SEARCH CONFIGURATION kapibala_search
      ALTER MAPPING FOR hword, hword_part, word
      WITH unaccent, simple;
  END IF;
END
$$;

-- 设置默认时区
ALTER DATABASE kapibala SET timezone TO 'Asia/Shanghai';

-- 设置默认文本搜索配置
ALTER DATABASE kapibala SET default_text_search_config TO 'pg_catalog.simple';

-- 创建只读用户（用于数据分析/监控，不影响应用）
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'kapibala_readonly') THEN
    CREATE ROLE kapibala_readonly WITH LOGIN PASSWORD 'readonly_password_change_me';
    GRANT CONNECT ON DATABASE kapibala TO kapibala_readonly;
    GRANT USAGE ON SCHEMA public TO kapibala_readonly;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT ON TABLES TO kapibala_readonly;
  END IF;
END
$$;

-- 输出初始化完成信息
DO $$
BEGIN
  RAISE NOTICE 'kapibala database initialized successfully';
END
$$;
