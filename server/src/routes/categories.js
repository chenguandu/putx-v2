import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';

const router = Router();

const COLUMNS = `
  SELECT c.id, c.name, c.sort_order AS sortOrder, c.created_at AS createdAt,
         (SELECT COUNT(*) FROM websites w WHERE w.category_id = c.id) AS websiteCount`;

/** 分类 FROM：登录用户注入其排序表（v5.4 每用户独立分类顺序） */
function fromClause(user) {
  return user
    ? `FROM categories c LEFT JOIN user_category_orders uo ON uo.category_id = c.id AND uo.user_id = ${user.id}`
    : 'FROM categories c';
}

function getOne(id, user) {
  return db.prepare(`${COLUMNS} ${fromClause(user)} WHERE c.id = ?`).get(id);
}

// ===== 分类列表（公开 + 可选认证；登录用户按各自顺序，游客按基础顺序） =====
router.get('/', optionalAuth, (req, res) => {
  const orderBy = req.user
    ? 'COALESCE(NULLIF(uo.sort_order, 0), c.sort_order) ASC, c.id ASC'
    : 'c.sort_order ASC, c.id ASC';
  res.json({
    code: 0,
    message: 'ok',
    data: db.prepare(`${COLUMNS} ${fromClause(req.user)} ORDER BY ${orderBy}`).all(),
  });
});

// ===== 分类重排（认证；仅当前用户视角，不影响他人） =====
router.post('/reorder', requireAuth, (req, res) => {
  const { orderedIds } = req.body ?? {};
  if (!Array.isArray(orderedIds) || orderedIds.length < 2) {
    throw new ApiError(400, 40000, 'orderedIds 必须为长度 ≥2 的数组');
  }
  if (orderedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new ApiError(400, 40000, 'orderedIds 元素必须为正整数');
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new ApiError(400, 40000, 'orderedIds 存在重复');
  }

  const placeholders = orderedIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id FROM categories WHERE id IN (${placeholders})`)
    .all(...orderedIds);
  if (rows.length !== orderedIds.length) {
    throw new ApiError(404, 40400, 'orderedIds 包含不存在的分类');
  }

  db.exec('BEGIN');
  try {
    const stmt = db.prepare(`
      INSERT INTO user_category_orders (user_id, category_id, sort_order)
      VALUES (?, ?, ?)
      ON CONFLICT (user_id, category_id) DO UPDATE SET sort_order = excluded.sort_order
    `);
    orderedIds.forEach((id, idx) => stmt.run(req.user.id, id, idx + 1));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ code: 0, message: 'ok', data: { updated: orderedIds.length } });
});

// ===== 新增分类（认证） =====
router.post('/', requireAuth, (req, res) => {
  const { name, sortOrder = 0 } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    throw new ApiError(400, 40000, '分类名称必填');
  }
  if (name.trim().length > 20) {
    throw new ApiError(400, 40000, '分类名称最多 20 个字符');
  }
  try {
    const info = db
      .prepare('INSERT INTO categories (name, sort_order) VALUES (?, ?)')
      .run(name.trim(), Number(sortOrder) || 0);
    res.json({
      code: 0,
      message: 'ok',
      data: getOne(info.lastInsertRowid, req.user),
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: categories.name')) {
      throw new ApiError(409, 40901, '分类名称已存在');
    }
    throw err;
  }
});

// ===== 重命名 / 排序（认证） =====
router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) throw new ApiError(404, 40400, '分类不存在');

  const body = req.body ?? {};
  const name = body.name !== undefined ? body.name : existing.name;
  const sortOrder = body.sortOrder !== undefined ? Number(body.sortOrder) : existing.sort_order;

  if (typeof name !== 'string' || !name.trim()) {
    throw new ApiError(400, 40000, '分类名称必填');
  }
  try {
    db.prepare('UPDATE categories SET name = ?, sort_order = ? WHERE id = ?').run(name.trim(), sortOrder, id);
    res.json({
      code: 0,
      message: 'ok',
      data: getOne(id, req.user),
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: categories.name')) {
      throw new ApiError(409, 40901, '分类名称已存在');
    }
    throw err;
  }
});

// ===== 删除分类（认证；ON DELETE SET NULL 自动将网站归入未分类） =====
router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  if (info.changes === 0) throw new ApiError(404, 40400, '分类不存在');
  res.json({ code: 0, message: 'ok', data: null });
});

export default router;
