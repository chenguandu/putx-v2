import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../utils/errors.js';
import { assertAuthPayload } from '../utils/validators.js';
import {
  JWT_SECRET,
  TOKEN_TTL,
  LOCK_START_AT,
  LOCK_BASE_MINUTES,
  LOCK_DAILY_MINUTES,
} from '../config.js';

const router = Router();

// ===== 登录锁定：服务端内存方案（重启即解除，单实例前提，已与用户确认） =====
// key = username（trimmed），value = { failed, lockedUntil }（lockedUntil 为 ms 时间戳或 null）
export const lockStore = new Map();

/** 指数锁定策略：<5 次不锁定；5~10 次 base×2^(n-5)；>10 次封顶 1 天（AC-L2/L3） */
export function computeLockMinutes(failed) {
  if (failed < LOCK_START_AT) return 0;
  if (failed > 10) return LOCK_DAILY_MINUTES;
  return LOCK_BASE_MINUTES * 2 ** (failed - LOCK_START_AT);
}

function signToken(admin) {
  return jwt.sign({ id: admin.id, username: admin.username }, JWT_SECRET, {
    expiresIn: TOKEN_TTL,
  });
}

function adminRow(admin) {
  return { id: admin.id, username: admin.username, createdAt: admin.createdAt };
}

// ===== 初始化管理员（仅首次可用） =====
router.post('/setup', (req, res) => {
  const { username, password } = req.body ?? {};
  assertAuthPayload(username, password);

  const count = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c;
  if (count > 0) {
    throw new ApiError(403, 40300, '系统已初始化');
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)')
    .run(username.trim(), hash);
  const admin = db
    .prepare('SELECT id, username, created_at AS createdAt FROM admins WHERE id = ?')
    .get(info.lastInsertRowid);

  res.json({ code: 0, message: 'ok', data: { token: signToken(admin), admin: adminRow(admin) } });
});

// ===== 系统状态（含登录锁定状态） =====
router.get('/status', (req, res) => {
  const initialized = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c > 0;
  let authenticated = false;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      jwt.verify(token, JWT_SECRET);
      authenticated = true;
    } catch {
      /* token 无效视为未登录 */
    }
  }

  // 锁定状态（单管理员：读取任一管理员账号的内存锁定记录）
  let locked = false;
  let lockedUntil = null;
  if (initialized) {
    const admin = db.prepare('SELECT username FROM admins LIMIT 1').get();
    const lock = lockStore.get(admin.username);
    if (lock?.lockedUntil && lock.lockedUntil > Date.now()) {
      locked = true;
      lockedUntil = new Date(lock.lockedUntil).toISOString();
    }
  }

  res.json({ code: 0, message: 'ok', data: { initialized, authenticated, locked, lockedUntil } });
});

// ===== 登录（失败锁定策略 + 防枚举） =====
router.post('/login', (req, res) => {
  const { username, password } = req.body ?? {};
  const name = (username || '').trim();

  const admin = db
    .prepare('SELECT id, username, password_hash, created_at AS createdAt FROM admins WHERE username = ?')
    .get(name);

  // ① 锁定判断（内存）：锁定期内直接拒绝，不计次、不延长（AC-L8）
  const lock = lockStore.get(name);
  const now = Date.now();
  if (lock?.lockedUntil && lock.lockedUntil > now) {
    const remainingMinutes = Math.max(1, Math.ceil((lock.lockedUntil - now) / 60000));
    throw new ApiError(429, 42901, '尝试次数过多，请稍后再试', {
      lockedUntil: new Date(lock.lockedUntil).toISOString(),
      remainingMinutes,
    });
  }
  // 锁定期满 → 自动解锁，重新计次
  if (lock?.lockedUntil && lock.lockedUntil <= now) {
    lockStore.delete(name);
  }

  // ② 密码校验
  const ok = admin && bcrypt.compareSync(password || '', admin.password_hash);
  if (ok) {
    lockStore.delete(name); // 成功登录：清除计数与锁定（AC-L5）
    res.json({ code: 0, message: 'ok', data: { token: signToken(admin), admin: adminRow(admin) } });
    return;
  }

  // ③ 失败计数 + 指数锁定（仅对存在的账号计数；防枚举：文案统一）
  if (admin) {
    const failed = (lockStore.get(name)?.failed ?? 0) + 1;
    const lockMinutes = computeLockMinutes(failed);
    lockStore.set(name, {
      failed,
      lockedUntil: lockMinutes > 0 ? now + lockMinutes * 60000 : null,
    });
    const remainingAttempts =
      failed < LOCK_START_AT ? LOCK_START_AT - failed : null;
    throw new ApiError(401, 40101, '用户名或密码错误', { remainingAttempts });
  }
  throw new ApiError(401, 40101, '用户名或密码错误', { remainingAttempts: null });
});

// ===== 登出（JWT 无状态：客户端丢弃 token 即可） =====
router.post('/logout', requireAuth, (_req, res) => {
  res.json({ code: 0, message: 'ok', data: null });
});

// ===== 当前管理员 =====
router.get('/me', requireAuth, (req, res) => {
  const admin = db
    .prepare('SELECT id, username, created_at AS createdAt FROM admins WHERE id = ?')
    .get(req.admin.id);
  res.json({ code: 0, message: 'ok', data: adminRow(admin) });
});

export default router;
