import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';

const router = Router();

const SELECT_CATEGORIES = `
  SELECT c.id, c.name, c.sort_order AS sortOrder, c.created_at AS createdAt,
         (SELECT COUNT(*) FROM websites w WHERE w.category_id = c.id) AS websiteCount
  FROM categories c`;

// ===== 分类列表（公开，含网站数） =====
router.get('/', (_req, res) => {
  res.json({
    code: 0,
    message: 'ok',
    data: db.prepare(`${SELECT_CATEGORIES} ORDER BY c.sort_order ASC, c.id ASC`).all(),
  });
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
      data: db.prepare(`${SELECT_CATEGORIES} WHERE c.id = ?`).get(info.lastInsertRowid),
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
      data: db.prepare(`${SELECT_CATEGORIES} WHERE c.id = ?`).get(id),
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: categories.name')) {
      throw new ApiError(409, 40901, '分类名称已存在');
    }
    throw err;
  }
});

// ===== 删除分类（认证；ON DELETE SET NULL 自动将网站归入未分类，AC-4） =====
router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  if (info.changes === 0) throw new ApiError(404, 40400, '分类不存在');
  res.json({ code: 0, message: 'ok', data: null });
});

export default router;
