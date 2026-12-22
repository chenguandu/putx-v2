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
  REFRESH_SECRET,
  REFRESH_TTL,
  LOCK_START_AT,
  LOCK_BASE_MINUTES,
  LOCK_DAILY_MINUTES,
} from '../config.js';

const router = Router();

// ===== 登录锁定：服务端内存方案（重启即解除，单实例前提） =====
// key = username（trimmed），value = { failed, lockedUntil }（ms 时间戳或 null）
export const lockStore = new Map();

/** 指数锁定策略：<5 次不锁定；5~10 次 base×2^(n-5)；>10 次封顶 1 天 */
export function computeLockMinutes(failed) {
  if (failed < LOCK_START_AT) return 0;
  if (failed > 10) return LOCK_DAILY_MINUTES;
  return LOCK_BASE_MINUTES * 2 ** (failed - LOCK_START_AT);
}

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      v: user.token_version ?? 0, // 踢下线版本号（v5.7）
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

function userRow(user) {
  return { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt };
}

/**
 * 签发 refresh token（无状态、不落库；每次刷新重新签发，有效期从签发时刻起算 REFRESH_TTL）
 * 与 access token 使用不同密钥（REFRESH_SECRET），并携带 typ='refresh' 双重隔离，
 * 避免 refresh token 被当作 access token 使用。
 */
function signRefreshToken(user) {
  return jwt.sign(
    {
      id: user.id,
      v: user.token_version ?? 0, // 与 access token 同一版本号：踢下线即失效
      typ: 'refresh',
    },
    REFRESH_SECRET,
    { expiresIn: REFRESH_TTL }
  );
}

/** 统一的登录态响应数据：access token + refresh token + 用户信息 */
function authData(user) {
  return {
    token: signToken(user),
    refreshToken: signRefreshToken(user),
    admin: userRow(user),
  };
}

// ===== 初始化管理员（仅首次可用） =====
router.post('/setup', (req, res) => {
  const { username, password } = req.body ?? {};
  assertAuthPayload(username, password);

  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count > 0) {
    throw new ApiError(403, 40300, '系统已初始化');
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')")
    .run(username.trim(), hash);
  const user = db
    .prepare(
      'SELECT id, username, role, token_version AS token_version, created_at AS createdAt FROM users WHERE id = ?'
    )
    .get(info.lastInsertRowid);

  res.json({ code: 0, message: 'ok', data: authData(user) });
});

// ===== 系统状态（含登录锁定状态） =====
router.get('/status', (req, res) => {
  const initialized = db.prepare('SELECT COUNT(*) AS c FROM users').get().c > 0;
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

  // 锁定状态（取首个管理员账号的内存锁定记录）
  let locked = false;
  let lockedUntil = null;
  if (initialized) {
    const admin = db.prepare("SELECT username FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
    const lock = admin ? lockStore.get(admin.username) : null;
    if (lock?.lockedUntil && lock.lockedUntil > Date.now()) {
      locked = true;
      lockedUntil = new Date(lock.lockedUntil).toISOString();
    }
  }

  res.json({ code: 0, message: 'ok', data: { initialized, authenticated, locked, lockedUntil } });
});

// ===== 登录（多用户 + 禁用校验 + 失败锁定 + 防枚举） =====
router.post('/login', (req, res) => {
  const { username, password } = req.body ?? {};
  const name = (username || '').trim();

  const user = db
    .prepare(
      'SELECT id, username, password_hash, role, is_active AS isActive, token_version AS token_version, created_at AS createdAt FROM users WHERE username = ?'
    )
    .get(name);

  // ① 锁定判断（内存）：锁定期内直接拒绝，不计次、不延长
  const lock = lockStore.get(name);
  const now = Date.now();
  if (lock?.lockedUntil && lock.lockedUntil > now) {
    const remainingMinutes = Math.max(1, Math.ceil((lock.lockedUntil - now) / 60000));
    throw new ApiError(429, 42901, '尝试次数过多，请稍后再试', {
      lockedUntil: new Date(lock.lockedUntil).toISOString(),
      remainingMinutes,
    });
  }
  if (lock?.lockedUntil && lock.lockedUntil <= now) {
    lockStore.delete(name); // 到期自动解锁
  }

  // ② 账号不存在 / 已禁用（禁用单独提示；不存在走统一文案防枚举）
  if (user && !user.isActive) {
    throw new ApiError(401, 40102, '账号已被禁用');
  }

  // ③ 密码校验
  const ok = user && bcrypt.compareSync(password || '', user.password_hash);
  if (ok) {
    lockStore.delete(name); // 成功登录：清除计数与锁定
    res.json({ code: 0, message: 'ok', data: authData(user) });
    return;
  }

  // ④ 失败计数 + 指数锁定（仅对存在的账号计数）
  if (user) {
    const failed = (lockStore.get(name)?.failed ?? 0) + 1;
    const lockMinutes = computeLockMinutes(failed);
    lockStore.set(name, {
      failed,
      lockedUntil: lockMinutes > 0 ? now + lockMinutes * 60000 : null,
    });
    const remainingAttempts = failed < LOCK_START_AT ? LOCK_START_AT - failed : null;
    throw new ApiError(401, 40101, '用户名或密码错误', { remainingAttempts });
  }
  throw new ApiError(401, 40101, '用户名或密码错误', { remainingAttempts: null });
});

// ===== 用 refresh token 换取新的 access token + 新的 refresh token（不挂 requireAuth） =====
// 无状态方案：不落库；每次刷新同时签发新的 refresh token（有效期重新按 REFRESH_TTL 计算），
// 前端需保存新 refresh token 供后续刷新使用。旧 refresh token 在自然过期前仍有效（不做服务端吊销）。
// 用户被删除 / 禁用 / 被踢下线（token_version 变化）时立即失效。
router.post('/refresh', (req, res) => {
  const refreshToken = req.body?.refreshToken;
  if (typeof refreshToken !== 'string' || refreshToken.trim() === '') {
    throw new ApiError(401, 40100, '未登录或登录已过期');
  }

  let payload;
  try {
    payload = jwt.verify(refreshToken, REFRESH_SECRET);
  } catch {
    throw new ApiError(401, 40100, '未登录或登录已过期');
  }

  // 令牌类型校验：只接受 refresh token，拒绝 access token 冒充
  if (payload?.typ !== 'refresh') {
    throw new ApiError(401, 40100, '未登录或登录已过期');
  }

  const user = db
    .prepare(
      'SELECT id, username, role, is_active AS isActive, token_version AS token_version FROM users WHERE id = ?'
    )
    .get(payload.id);
  if (!user) {
    throw new ApiError(401, 40100, '未登录或登录已过期');
  }
  if (!user.isActive) {
    throw new ApiError(401, 40102, '账号已被禁用');
  }
  // 踢下线校验：refresh token 版本号必须与当前一致
  if ((payload.v ?? 0) !== user.token_version) {
    throw new ApiError(401, 40100, '未登录或登录已过期');
  }

  res.json({
    code: 0,
    message: 'ok',
    data: { token: signToken(user), refreshToken: signRefreshToken(user) },
  });
});

// ===== 登出（JWT 无状态：客户端丢弃 token 即可） =====
router.post('/logout', requireAuth, (_req, res) => {
  res.json({ code: 0, message: 'ok', data: null });
});

// ===== 当前用户 =====
router.get('/me', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, username, role, created_at AS createdAt FROM users WHERE id = ?')
    .get(req.user.id);
  res.json({ code: 0, message: 'ok', data: userRow(user) });
});

export default router;
