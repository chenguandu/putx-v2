import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';
import { assertAuthPayload } from '../utils/validators.js';
import { listOnline, removeOnline } from '../online.js';

const router = Router();

const SELECT_USER = (extra = '') => `
  SELECT u.id, u.username, u.role, u.is_active AS isActive, u.created_at AS createdAt,
         (SELECT COUNT(*) FROM websites w WHERE w.owner_id = u.id) AS websiteCount
  FROM users u ${extra}`;

// ===== 在线用户列表（🔒 仅 admin） =====
router.get('/online', requireAuth, requireAdmin, (_req, res) => {
  res.json({ code: 0, message: 'ok', data: listOnline() });
});

// ===== 踢下线（🔒 仅 admin；token 版本 +1 使已签发 token 立即失效） =====
router.post('/:id/kick', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) {
    throw new ApiError(403, 40303, '不能踢自己下线');
  }
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!target) throw new ApiError(404, 40400, '用户不存在');
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(id);
  removeOnline(id);
  res.json({ code: 0, message: 'ok', data: null });
});

// ===== 用户列表（🔒 仅 admin，完整字段） =====
router.get('/', requireAuth, requireAdmin, (_req, res) => {
  res.json({
    code: 0,
    message: 'ok',
    data: db.prepare(`${SELECT_USER()} ORDER BY u.id ASC`).all(),
  });
});

// ===== 用户选项（认证用户可用，供可见用户选择器：仅 id+username） =====
router.get('/options', requireAuth, (_req, res) => {
  res.json({
    code: 0,
    message: 'ok',
    data: db.prepare('SELECT id, username FROM users ORDER BY id ASC').all(),
  });
});

// ===== 创建用户（🔒 admin） =====
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const { username, password, role = 'user' } = req.body ?? {};
  assertAuthPayload(username, password);
  if (role !== 'admin' && role !== 'user') {
    throw new ApiError(400, 40000, '角色必须为 admin 或 user');
  }
  try {
    const info = db
      .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run(username.trim(), bcrypt.hashSync(password, 10), role);
    res.json({
      code: 0,
      message: 'ok',
      data: db.prepare(`${SELECT_USER()} WHERE u.id = ?`).get(info.lastInsertRowid),
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: users.username')) {
      throw new ApiError(409, 40901, '用户名已存在');
    }
    throw err;
  }
});

// ===== 更新用户：重置密码 / 改角色 / 禁用启用（🔒 admin，自我保护） =====
router.put('/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) throw new ApiError(404, 40400, '用户不存在');

  const body = req.body ?? {};

  // 自我保护：禁止把当前 admin 降级或禁用
  if (id === req.user.id) {
    if (body.role === 'user' || body.isActive === 0) {
      throw new ApiError(403, 40303, '不能降级或禁用当前登录的管理员账号');
    }
  }

  const role = body.role !== undefined ? body.role : target.role;
  const isActive = body.isActive !== undefined ? Number(body.isActive) : target.is_active;
  if (role !== 'admin' && role !== 'user') {
    throw new ApiError(400, 40000, '角色必须为 admin 或 user');
  }
  if (isActive !== 0 && isActive !== 1) {
    throw new ApiError(400, 40000, 'isActive 必须为 0 或 1');
  }

  db.prepare('UPDATE users SET role = ?, is_active = ? WHERE id = ?').run(role, isActive, id);
  if (body.password !== undefined) {
    assertAuthPayload(target.username, body.password);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      bcrypt.hashSync(body.password, 10),
      id
    );
  }

  res.json({
    code: 0,
    message: 'ok',
    data: db.prepare(`${SELECT_USER()} WHERE u.id = ?`).get(id),
  });
});

// ===== 删除用户（🔒 admin；私有网站删除、公开网站转移给管理员，事务） =====
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) {
    throw new ApiError(403, 40303, '不能删除当前登录的管理员账号');
  }
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!target) throw new ApiError(404, 40400, '用户不存在');

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM websites WHERE owner_id = ? AND is_public = 0').run(id); // 私有删除（授权级联）
    db.prepare('UPDATE websites SET owner_id = ? WHERE owner_id = ? AND is_public = 1').run(
      req.user.id,
      id
    ); // 公开转移给管理员
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ code: 0, message: 'ok', data: null });
});

export default router;
