-- =============================================================
-- 网址导航网站 · SQLite 表结构 v2.0（含拖拽排序支持）
-- =============================================================

-- 1. 管理员表（单管理员，密码 bcrypt 哈希存储）
CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 2. 分类表
CREATE TABLE IF NOT EXISTS categories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 3. 网站表
--    sort_order   = 分类内排序（分类页签视图）
--    global_order = 全局排序（"全部"页签视图），与 sort_order 完全独立
CREATE TABLE IF NOT EXISTS websites (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    url          TEXT    NOT NULL UNIQUE,
    category_id  INTEGER,
    description  TEXT,
    favicon      TEXT,
    visit_count  INTEGER NOT NULL DEFAULT 0,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    global_order INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

-- 4. 索引（idx_websites_global 由 db.js 在迁移后创建，兼容存量库）
CREATE INDEX IF NOT EXISTS idx_websites_category ON websites(category_id);
CREATE INDEX IF NOT EXISTS idx_websites_visit   ON websites(visit_count DESC);

-- 5. 触发器：更新时自动刷新 updated_at
CREATE TRIGGER IF NOT EXISTS trg_websites_updated
AFTER UPDATE ON websites
FOR EACH ROW
BEGIN
    UPDATE websites SET updated_at = datetime('now', 'localtime') WHERE id = OLD.id;
END;
