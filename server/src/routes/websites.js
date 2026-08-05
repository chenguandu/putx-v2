import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';
import { isValidUrl } from '../utils/validators.js';
import { faviconFor } from '../utils/favicon.js';

const router = Router();

const SELECT_WEBSITES = `
  SELECT w.id, w.name, w.url, w.category_id AS categoryId, c.name AS categoryName,
         w.description, w.favicon, w.visit_count AS visitCount,
         w.sort_order AS sortOrder, w.global_order AS globalOrder,
         w.created_at AS createdAt, w.updated_at AS updatedAt
  FROM websites w
  LEFT JOIN categories c ON c.id = w.category_id`;

function getOne(id) {
  return db.prepare(`${SELECT_WEBSITES} WHERE w.id = ?`).get(id);
}

// ===== 网站列表（公开，支持分类/关键词/排序） =====
router.get('/', (req, res) => {
  const { categoryId, keyword, sort } = req.query;
  const where = [];
  const params = [];
  const hasCategory = categoryId !== undefined;

  if (hasCategory) {
    const cid = Number(categoryId);
    if (!Number.isInteger(cid)) throw new ApiError(400, 40000, 'categoryId 非法');
    where.push('w.category_id = ?');
    params.push(cid);
  }

  if (keyword) {
    // 转义 LIKE 通配符，防注入与误匹配
    const escaped = String(keyword).replace(/[\\%_]/g, (m) => '\\' + m);
    where.push("(w.name LIKE ? ESCAPE '\\' OR w.url LIKE ? ESCAPE '\\')");
    params.push(`%${escaped}%`, `%${escaped}%`);
  }

  // 排序：manual = 全局视图按 global_order / 分类视图按 sort_order（契约 v2.0）
  const orderMap = {
    visit: 'w.visit_count DESC, w.id ASC',
    name: 'w.name COLLATE NOCASE ASC, w.id ASC',
    createdAt: 'w.created_at DESC, w.id DESC',
    manual: hasCategory ? 'w.sort_order ASC, w.id ASC' : 'w.global_order ASC, w.id ASC',
  };
  const orderBy = orderMap[sort] || orderMap.visit;
  const sql = `${SELECT_WEBSITES}${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy}`;

  res.json({ code: 0, message: 'ok', data: db.prepare(sql).all(...params) });
});

// ===== 重排（认证；全局排序 / 分类内排序，事务保证原子性） =====
router.post('/reorder', requireAuth, (req, res) => {
  const { orderedIds, categoryId } = req.body ?? {};

  // 参数校验
  if (!Array.isArray(orderedIds) || orderedIds.length < 2) {
    throw new ApiError(400, 40000, 'orderedIds 必须为长度 ≥2 的数组');
  }
  if (orderedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new ApiError(400, 40000, 'orderedIds 元素必须为正整数');
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new ApiError(400, 40000, 'orderedIds 存在重复');
  }

  // 校验 id 全部存在
  const placeholders = orderedIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, category_id AS categoryId FROM websites WHERE id IN (${placeholders})`)
    .all(...orderedIds);
  if (rows.length !== orderedIds.length) {
    throw new ApiError(404, 40400, 'orderedIds 包含不存在的网站');
  }

  // 确定排序维度
  let column;
  if (categoryId !== undefined) {
    column = 'sort_order';
    const cid = Number(categoryId);
    if (!Number.isInteger(cid)) throw new ApiError(400, 40000, 'categoryId 非法');
    if (rows.some((r) => r.categoryId !== cid)) {
      throw new ApiError(400, 40000, 'orderedIds 包含不属于该分类的网站');
    }
  } else {
    column = 'global_order';
  }

  // 事务批量更新（column 来自白名单，无注入面）
  db.exec('BEGIN');
  try {
    const stmt = db.prepare(`UPDATE websites SET ${column} = ? WHERE id = ?`);
    orderedIds.forEach((id, idx) => stmt.run(idx + 1, id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ code: 0, message: 'ok', data: { updated: orderedIds.length } });
});

// ===== 新增网站（认证；默认排全局末尾 + 分类内末尾） =====
router.post('/', requireAuth, (req, res) => {
  const { name, url, categoryId = null, description = null } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim()) {
    throw new ApiError(400, 40000, '网站名称必填');
  }
  if (!isValidUrl(url)) {
    throw new ApiError(400, 40001, '网址格式非法，需以 http(s):// 开头');
  }

  let catId = null;
  if (categoryId != null && categoryId !== '') {
    catId = Number(categoryId);
    if (!Number.isInteger(catId) || !db.prepare('SELECT id FROM categories WHERE id = ?').get(catId)) {
      throw new ApiError(400, 40000, '所选分类不存在');
    }
  }

  // 默认排序位：全局末尾 + 分类内末尾（契约 v2.0 变更 4）
  const globalNext = db
    .prepare('SELECT COALESCE(MAX(global_order), 0) + 1 AS next FROM websites')
    .get().next;
  let catNext = 0;
  if (catId) {
    catNext = db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM websites WHERE category_id = ?')
      .get(catId).next;
  }

  try {
    const info = db
      .prepare(
        'INSERT INTO websites (name, url, category_id, description, favicon, sort_order, global_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(name.trim(), url.trim(), catId, description?.trim() || null, faviconFor(url), catId ? catNext : 0, globalNext);
    res.json({ code: 0, message: 'ok', data: getOne(info.lastInsertRowid) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: websites.url')) {
      throw new ApiError(409, 40900, '该网址已存在');
    }
    throw err;
  }
});

// ===== 编辑网站（认证，部分字段更新；不改变排序位） =====
router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM websites WHERE id = ?').get(id);
  if (!existing) throw new ApiError(404, 40400, '网站不存在');

  const body = req.body ?? {};
  const name = body.name !== undefined ? body.name : existing.name;
  const url = body.url !== undefined ? body.url : existing.url;
  let categoryId = body.categoryId !== undefined ? body.categoryId : existing.category_id;
  const description = body.description !== undefined ? body.description : existing.description;

  if (typeof name !== 'string' || !name.trim()) {
    throw new ApiError(400, 40000, '网站名称必填');
  }
  if (!isValidUrl(url)) {
    throw new ApiError(400, 40001, '网址格式非法，需以 http(s):// 开头');
  }

  let catId = null;
  if (categoryId != null && categoryId !== '') {
    catId = Number(categoryId);
    if (!Number.isInteger(catId) || !db.prepare('SELECT id FROM categories WHERE id = ?').get(catId)) {
      throw new ApiError(400, 40000, '所选分类不存在');
    }
  }

  try {
    db.prepare(
      'UPDATE websites SET name = ?, url = ?, category_id = ?, description = ?, favicon = ? WHERE id = ?'
    ).run(name.trim(), url.trim(), catId, description?.trim() || null, faviconFor(url), id);
    res.json({ code: 0, message: 'ok', data: getOne(id) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: websites.url')) {
      throw new ApiError(409, 40900, '该网址已存在');
    }
    throw err;
  }
});

// ===== 删除网站（认证） =====
router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('DELETE FROM websites WHERE id = ?').run(id);
  if (info.changes === 0) throw new ApiError(404, 40400, '网站不存在');
  res.json({ code: 0, message: 'ok', data: null });
});

// ===== 访问计数 +1（公开） =====
router.post('/:id/visit', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare('UPDATE websites SET visit_count = visit_count + 1 WHERE id = ?').run(id);
  if (info.changes === 0) throw new ApiError(404, 40400, '网站不存在');
  const row = db.prepare('SELECT visit_count AS visitCount FROM websites WHERE id = ?').get(id);
  res.json({ code: 0, message: 'ok', data: { id, visitCount: row.visitCount } });
});

export default router;
