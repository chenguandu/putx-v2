-- =============================================================
-- 网址导航网站 · SQLite 表结构 v5.0（多用户 + 网站可见性）
-- =============================================================

-- 1. 用户表（替代 admins；role 区分权限，is_active 控制禁用）
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    is_active     INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 2. 分类表
CREATE TABLE IF NOT EXISTS categories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 3. 网站表（含可见性：owner_id + is_public，授权表见 website_visible_users）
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
    owner_id     INTEGER,
    is_public    INTEGER NOT NULL DEFAULT 0,
    is_enabled   INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
    FOREIGN KEY (owner_id)    REFERENCES users(id)      ON DELETE SET NULL
);

-- 4. 可见用户授权表（多对多，级联删除）
CREATE TABLE IF NOT EXISTS website_visible_users (
    website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    PRIMARY KEY (website_id, user_id)
);

-- 5. 用户排序表（每用户独立排序：全局 + 分类内，v5.1）
CREATE TABLE IF NOT EXISTS user_website_orders (
    user_id        INTEGER NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
    website_id     INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    global_order   INTEGER NOT NULL DEFAULT 0,
    category_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, website_id)
);
CREATE INDEX IF NOT EXISTS idx_uwo_user ON user_website_orders(user_id);

-- 6. 用户分类排序表（每用户独立分类顺序，v5.4）
CREATE TABLE IF NOT EXISTS user_category_orders (
    user_id     INTEGER NOT NULL REFERENCES users(id)       ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id)  ON DELETE CASCADE,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_uco_user ON user_category_orders(user_id);

-- 7. 索引（idx_websites_owner 由 db.js 在迁移后创建，兼容存量库）
CREATE INDEX IF NOT EXISTS idx_websites_category ON websites(category_id);
CREATE INDEX IF NOT EXISTS idx_websites_visit   ON websites(visit_count DESC);
CREATE INDEX IF NOT EXISTS idx_websites_global  ON websites(global_order ASC);
CREATE INDEX IF NOT EXISTS idx_wvu_user         ON website_visible_users(user_id);

-- 8. 触发器：更新时自动刷新 updated_at
CREATE TRIGGER IF NOT EXISTS trg_websites_updated
AFTER UPDATE ON websites
FOR EACH ROW
BEGIN
    UPDATE websites SET updated_at = datetime('now', 'localtime') WHERE id = OLD.id;
END;
