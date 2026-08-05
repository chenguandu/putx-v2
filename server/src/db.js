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

// 轻量迁移：v1.x → v2.0 新增 global_order 列（存量库兼容）
const cols = db.prepare('PRAGMA table_info(websites)').all().map((c) => c.name);
if (!cols.includes('global_order')) {
  db.exec('ALTER TABLE websites ADD COLUMN global_order INTEGER NOT NULL DEFAULT 0;');
  db.exec('UPDATE websites SET global_order = id WHERE global_order = 0;');
  console.log('✓ [migration] websites.global_order 已新增并初始化（v1 → v2）');
}

// 全局排序索引：必须在迁移之后创建（新库旧库统一路径）
db.exec('CREATE INDEX IF NOT EXISTS idx_websites_global ON websites(global_order ASC);');

// 种子数据：仅当分类表与网站表均为空时导入（保证幂等，避免 FK 悬空）
const catCount = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
const webCount = db.prepare('SELECT COUNT(*) AS c FROM websites').get().c;
if (catCount === 0 && webCount === 0) {
  db.exec(readFileSync(path.join(__dirname, 'seed.sql'), 'utf8'));
}

export function closeDb() {
  db.close();
}
