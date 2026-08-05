import { Router } from 'express';
import { db } from '../db.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';
import { isValidUrl } from '../utils/validators.js';
import { resolveFavicon } from '../utils/favicon.js';

const router = Router();

const COLUMNS = `
  SELECT w.id, w.name, w.url, w.category_id AS categoryId, c.name AS categoryName,
         w.description, w.favicon, w.visit_count AS visitCount,
         w.sort_order AS sortOrder, w.global_order AS globalOrder,
         w.owner_id AS ownerId, ou.username AS ownerName,
         w.is_public AS isPublic,
         w.is_enabled AS isEnabled,
         COALESCE((SELECT json_group_array(v.user_id) FROM website_visible_users v WHERE v.website_id = w.id), '[]') AS visibleUserIds,
         w.created_at AS createdAt, w.updated_at AS updatedAt`;
const BASE_FROM = `
  FROM websites w
  LEFT JOIN categories c ON c.id = w.category_id
  LEFT JOIN users ou ON ou.id = w.owner_id`;

const SELECT_WEBSITES = `${COLUMNS} ${BASE_FROM}`;

/** 将 SQLite 原始行映射为前端对象（解析可见用户 JSON） */
function mapWebsite(row) {
  if (!row) return row;
  return { ...row, visibleUserIds: JSON.parse(row.visibleUserIds || '[]') };
}

function getOne(id) {
  return mapWebsite(db.prepare(`${SELECT_WEBSITES} WHERE w.id = ?`).get(id));
}

/** 当前用户可见性条件（匿名=仅公开；用户=公开+自己+被授权；admin=全部） */
function visibilityWhere(user) {
  if (!user) return 'w.is_public = 1';
  if (user.role === 'admin') return '1 = 1';
  return `(w.is_public = 1 OR w.owner_id = ? OR
          w.id IN (SELECT website_id FROM website_visible_users WHERE user_id = ?))`;
}

function visibilityParams(user) {
  if (user && user.role !== 'admin') return [user.id, user.id];
  return [];
}

/** 校验并归一化 visibleUserIds */
function normalizeVisibleIds(visibleUserIds) {
  if (visibleUserIds === undefined) return null; // 未提供：不修改
  if (!Array.isArray(visibleUserIds)) {
    throw new ApiError(400, 40000, 'visibleUserIds 必须为数组');
  }
  const ids = [...new Set(visibleUserIds.map(Number))];
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new ApiError(400, 40000, 'visibleUserIds 元素必须为正整数');
  }
  if (ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',');
    const cnt = db
      .prepare(`SELECT COUNT(*) AS c FROM users WHERE id IN (${placeholders})`)
      .get(...ids).c;
    if (cnt !== ids.length) {
      throw new ApiError(400, 40002, '可见用户列表包含无效用户');
    }
  }
  return ids;
}

// ===== 网站列表（公开接口 + 可选认证；按可见性过滤） =====
router.get('/', optionalAuth, (req, res) => {
  const { categoryId, keyword, sort, ownerId, mine, includeDisabled } = req.query;
  const where = [];
  const params = [];
  const hasCategory = categoryId !== undefined;

  if (hasCategory) {
    const cid = Number(categoryId);
    if (!Number.isInteger(cid)) throw new ApiError(400, 40000, 'categoryId 非法');
    where.push('w.category_id = ?');
    params.push(cid);
  }

  // 按所有者过滤（仅管理员；ownerId=0 表示未归属）
  if (ownerId !== undefined) {
    if (req.user?.role !== 'admin') {
      throw new ApiError(403, 40301, '无权限：仅管理员可按所有者过滤');
    }
    const oid = Number(ownerId);
    if (oid === 0) {
      where.push('w.owner_id IS NULL');
    } else if (Number.isInteger(oid) && oid > 0) {
      where.push('w.owner_id = ?');
      params.push(oid);
    } else {
      throw new ApiError(400, 40000, 'ownerId 非法');
    }
  }

  if (keyword) {
    const escaped = String(keyword).replace(/[\\%_]/g, (m) => '\\' + m);
    where.push("(w.name LIKE ? ESCAPE '\\' OR w.url LIKE ? ESCAPE '\\')");
    params.push(`%${escaped}%`, `%${escaped}%`);
  }

  // 视图判定（v6.0）：mine=本人管理（含停用）/ includeDisabled=管理员全量（含停用）/ 默认展示（仅启用）
  const isMineView = mine === '1' || mine === 'true';
  const isAdminAllView = includeDisabled === '1' || includeDisabled === 'true';
  if (isMineView) {
    if (!req.user) throw new ApiError(401, 40100, '未登录或登录已过期');
    where.push('w.owner_id = ?');
    params.push(req.user.id);
  } else if (isAdminAllView) {
    if (req.user?.role !== 'admin') {
      throw new ApiError(403, 40301, '无权限：仅管理员可查看停用网站');
    }
  } else {
    // 展示视图：仅启用 + 可见性过滤
    where.push('w.is_enabled = 1');
    where.push(visibilityWhere(req.user));
    params.push(...visibilityParams(req.user));
  }

  // 排序（v5.1 每用户独立）：manual = 登录用户按各自排序表（基础顺序兜底），匿名用基础顺序
  let from = BASE_FROM;
  let orderBy;
  if (sort === 'manual') {
    if (req.user) {
      // 仅查询所需列时注入用户排序表连接（user_id 来自 req.user.id，为整数，无注入面）
      from += ` LEFT JOIN user_website_orders uo ON uo.website_id = w.id AND uo.user_id = ${req.user.id}`;
      orderBy = hasCategory
        ? 'COALESCE(NULLIF(uo.category_order, 0), w.sort_order) ASC, w.id ASC'
        : 'COALESCE(NULLIF(uo.global_order, 0), w.global_order) ASC, w.id ASC';
    } else {
      orderBy = hasCategory ? 'w.sort_order ASC, w.id ASC' : 'w.global_order ASC, w.id ASC';
    }
  } else {
    const orderMap = {
      visit: 'w.visit_count DESC, w.id ASC',
      name: 'w.name COLLATE NOCASE ASC, w.id ASC',
      createdAt: 'w.created_at DESC, w.id DESC',
    };
    orderBy = orderMap[sort] || orderMap.visit;
  }
  const sql = `${COLUMNS} ${from}${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY ${orderBy}`;

  res.json({ code: 0, message: 'ok', data: db.prepare(sql).all(...params).map(mapWebsite) });
});

// ===== 重排（认证；仅允许操作当前用户可见的网站） =====
router.post('/reorder', requireAuth, (req, res) => {
  const { orderedIds, categoryId } = req.body ?? {};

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
    .prepare(`SELECT id, category_id AS categoryId, owner_id AS ownerId, is_public AS isPublic FROM websites WHERE id IN (${placeholders})`)
    .all(...orderedIds);
  if (rows.length !== orderedIds.length) {
    throw new ApiError(404, 40400, 'orderedIds 包含不存在的网站');
  }

  // 可见性校验（非 admin：全部 id 必须对当前用户可见）
  if (req.user.role !== 'admin') {
    const visibleIds = new Set(
      db
        .prepare(
          `SELECT w.id FROM websites w WHERE w.is_public = 1 OR w.owner_id = ?
           OR w.id IN (SELECT website_id FROM website_visible_users WHERE user_id = ?)`
        )
        .all(req.user.id, req.user.id)
        .map((r) => r.id)
    );
    if (orderedIds.some((id) => !visibleIds.has(id))) {
      throw new ApiError(400, 40000, 'orderedIds 包含不可见的网站');
    }
  }

  // 停用校验（v6.0）：停用网站不出现在展示页，不可参与排序
  const disabledRows = db
    .prepare(`SELECT id FROM websites WHERE id IN (${placeholders}) AND is_enabled = 0`)
    .all(...orderedIds);
  if (disabledRows.length > 0) {
    throw new ApiError(400, 40000, 'orderedIds 包含已停用的网站');
  }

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

  db.exec('BEGIN');
  try {
    // v5.1：写入当前用户的排序表（upsert，仅更新本次重排的维度，另一维度保留）
    const stmt = db.prepare(`
      INSERT INTO user_website_orders (user_id, website_id, global_order, category_order)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, website_id) DO UPDATE SET
        global_order = CASE WHEN excluded.global_order = 0 THEN user_website_orders.global_order ELSE excluded.global_order END,
        category_order = CASE WHEN excluded.category_order = 0 THEN user_website_orders.category_order ELSE excluded.category_order END
    `);
    orderedIds.forEach((id, idx) => {
      if (column === 'global_order') {
        stmt.run(req.user.id, id, idx + 1, 0);
      } else {
        stmt.run(req.user.id, id, 0, idx + 1);
      }
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ code: 0, message: 'ok', data: { updated: orderedIds.length } });
});

// ===== 新增网站（认证；默认私有，可指定公开/可见用户） =====
router.post('/', requireAuth, (req, res) => {
  const {
    name,
    url,
    categoryId = null,
    description = null,
    isPublic = false,
    visibleUserIds,
    isEnabled = true,
    favicon = null,
  } = req.body ?? {};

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

  const isPublicFlag = isPublic ? 1 : 0;
  const isEnabledFlag = isEnabled ? 1 : 0;
  // 公开时忽略可见用户列表；非公开时才校验授权用户
  const visibleIds = isPublicFlag ? [] : normalizeVisibleIds(visibleUserIds) ?? [];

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
    db.exec('BEGIN');
    const info = db
      .prepare(
        'INSERT INTO websites (name, url, category_id, description, favicon, sort_order, global_order, owner_id, is_public, is_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        name.trim(),
        url.trim(),
        catId,
        description?.trim() || null,
        resolveFavicon(url, favicon),
        catId ? catNext : 0,
        globalNext,
        req.user.id,
        isPublicFlag,
        isEnabledFlag
      );
    const websiteId = info.lastInsertRowid;
    if (visibleIds.length > 0) {
      const stmt = db.prepare(
        'INSERT INTO website_visible_users (website_id, user_id) VALUES (?, ?)'
      );
      visibleIds.forEach((uid) => stmt.run(websiteId, uid));
    }
    db.exec('COMMIT');
    res.json({ code: 0, message: 'ok', data: getOne(websiteId) });
  } catch (err) {
    db.exec('ROLLBACK');
    if (String(err.message).includes('UNIQUE constraint failed: websites.url')) {
      throw new ApiError(409, 40900, '该网址已存在');
    }
    throw err;
  }
});

// ===== 编辑网站（认证；非 admin 仅限所有者） =====
router.put('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM websites WHERE id = ?').get(id);
  if (!existing) throw new ApiError(404, 40400, '网站不存在');

  // 权限：admin 或所有者
  if (req.user.role !== 'admin' && existing.owner_id !== req.user.id) {
    throw new ApiError(403, 40302, '无权限操作该网站');
  }

  const body = req.body ?? {};
  const name = body.name !== undefined ? body.name : existing.name;
  const url = body.url !== undefined ? body.url : existing.url;
  let categoryId = body.categoryId !== undefined ? body.categoryId : existing.category_id;
  const description = body.description !== undefined ? body.description : existing.description;
  const isPublicFlag =
    body.isPublic !== undefined ? (body.isPublic ? 1 : 0) : existing.is_public;
  const isEnabledFlag =
    body.isEnabled !== undefined ? (body.isEnabled ? 1 : 0) : existing.is_enabled;
  // 图标：不传保留原值；传空字符串 → 恢复默认（站点根 /favicon.ico）
  const favicon =
    body.favicon !== undefined ? resolveFavicon(url, body.favicon) : existing.favicon;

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

  // 可见用户列表：仅非公开且显式提供时更新；公开则清空
  let visibleIds = null;
  if (body.visibleUserIds !== undefined || isPublicFlag === 1) {
    visibleIds = isPublicFlag ? [] : normalizeVisibleIds(body.visibleUserIds) ?? [];
  }

  try {
    db.exec('BEGIN');
    db.prepare(
      'UPDATE websites SET name = ?, url = ?, category_id = ?, description = ?, favicon = ?, is_public = ?, is_enabled = ? WHERE id = ?'
    ).run(
      name.trim(),
      url.trim(),
      catId,
      description?.trim() || null,
      resolveFavicon(url, favicon),
      isPublicFlag,
      isEnabledFlag,
      id
    );
    if (visibleIds !== null) {
      db.prepare('DELETE FROM website_visible_users WHERE website_id = ?').run(id);
      if (visibleIds.length > 0) {
        const stmt = db.prepare(
          'INSERT INTO website_visible_users (website_id, user_id) VALUES (?, ?)'
        );
        visibleIds.forEach((uid) => stmt.run(id, uid));
      }
    }
    db.exec('COMMIT');
    res.json({ code: 0, message: 'ok', data: getOne(id) });
  } catch (err) {
    db.exec('ROLLBACK');
    if (String(err.message).includes('UNIQUE constraint failed: websites.url')) {
      throw new ApiError(409, 40900, '该网址已存在');
    }
    throw err;
  }
});

// ===== 删除网站（认证；非 admin 仅限所有者） =====
router.delete('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, owner_id AS ownerId FROM websites WHERE id = ?').get(id);
  if (!existing) throw new ApiError(404, 40400, '网站不存在');
  if (req.user.role !== 'admin' && existing.ownerId !== req.user.id) {
    throw new ApiError(403, 40302, '无权限操作该网站');
  }
  db.prepare('DELETE FROM websites WHERE id = ?').run(id); // 授权记录级联删除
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
