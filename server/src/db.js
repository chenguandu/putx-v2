import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'daohang.db');

mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec(readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// ===== 轻量迁移（逐版本幂等，新库旧库统一路径） =====

// v1 → v2：global_order 列（拖拽排序）
const webCols = db.prepare('PRAGMA table_info(websites)').all().map((c) => c.name);
if (!webCols.includes('global_order')) {
  db.exec('ALTER TABLE websites ADD COLUMN global_order INTEGER NOT NULL DEFAULT 0;');
  db.exec('UPDATE websites SET global_order = id WHERE global_order = 0;');
  console.log('✓ [migration] websites.global_order 已新增并初始化（v1 → v2）');
}

// v4 → v5：多用户 + 网站可见性
// ① users 表兜底创建（schema.sql 已建，此处仅防御）
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (userCols.length === 0) {
  db.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);
}
// ② admins 数据 → users（密码哈希保留，登录不失效）
const adminsTable = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admins'")
  .get();
const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (adminsTable && userCount === 0) {
  const adminCount = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c;
  if (adminCount > 0) {
    db.prepare(
      "INSERT INTO users (username, password_hash, role) SELECT username, password_hash, 'admin' FROM admins"
    ).run();
    console.log('✓ [migration] admins → users（role=admin，密码保留）');
  }
}
// ③ websites 可见性字段 + 存量归属管理员且公开（保持现状不突变）
if (!webCols.includes('owner_id')) {
  db.exec('ALTER TABLE websites ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;');
  db.exec('ALTER TABLE websites ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0;');
  const adminRow = db
    .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")
    .get();
  if (adminRow) {
    db.prepare('UPDATE websites SET owner_id = ?, is_public = 1 WHERE is_public = 0').run(adminRow.id);
  } else {
    db.prepare('UPDATE websites SET is_public = 1 WHERE is_public = 0').run();
  }
  console.log('✓ [migration] websites 可见性字段就绪（存量归属管理员且公开）');
  // owner 索引：迁移后创建（新库旧库统一路径）
  db.exec('CREATE INDEX IF NOT EXISTS idx_websites_owner ON websites(owner_id);');
}

// v5 → v5.7：users.token_version（踢下线支持）
const userColsV2 = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userColsV2.includes('token_version')) {
  db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;');
  console.log('✓ [migration] users.token_version 已新增（v5.7 踢下线支持）');
}

// v5 → v6.0：websites.is_enabled（启用/停用）
const webColsV6 = db.prepare('PRAGMA table_info(websites)').all().map((c) => c.name);
if (!webColsV6.includes('is_enabled')) {
  db.exec('ALTER TABLE websites ADD COLUMN is_enabled INTEGER NOT NULL DEFAULT 1;');
  console.log('✓ [migration] websites.is_enabled 已新增（v6.0 启用/停用支持）');
}

// 种子数据：仅当分类表与网站表均为空时导入（幂等）
const catCount = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
const webCount = db.prepare('SELECT COUNT(*) AS c FROM websites').get().c;
if (catCount === 0 && webCount === 0) {
  db.exec(readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));
}

export function closeDb() {
  db.close();
}
