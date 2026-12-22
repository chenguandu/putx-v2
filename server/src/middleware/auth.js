import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { ApiError } from '../utils/errors.js';
import { JWT_SECRET } from '../config.js';
import { touchOnline } from '../online.js';

function loadUser(payload) {
  return db
    .prepare(
      'SELECT id, username, role, is_active AS isActive, token_version AS token_version FROM users WHERE id = ?'
    )
    .get(payload?.id);
}

/** 认证中间件：解析 Bearer token，校验用户存在且未禁用，注入 req.user */
export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return next(new ApiError(401, 40100, '未登录或登录已过期'));
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = loadUser(payload);
    if (!user) return next(new ApiError(401, 40100, '未登录或登录已过期'));
    if (!user.isActive) return next(new ApiError(401, 40102, '账号已被禁用'));
    // 踢下线校验：token 携带的版本号必须与当前一致（存量 token 无 v 按 0 处理，兼容升级）
    if ((payload.v ?? 0) !== user.token_version) {
      return next(new ApiError(401, 40100, '未登录或登录已过期'));
    }
    req.user = user;
    touchOnline(user);
    next();
  } catch {
    next(new ApiError(401, 40100, '未登录或登录已过期'));
  }
}

/** 管理员中间件：必须跟在 requireAuth 之后 */
export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') {
    return next(new ApiError(403, 40301, '无权限：需要管理员身份'));
  }
  next();
}

/**
 * 可选认证：有效 token 注入 req.user，无效则匿名（用于公开接口的可见性过滤）。
 * 若请求携带了 Bearer token 但未被接受，响应头返回 X-Auth-Status: invalid，
 * 供前端识别"token 已失效"并自动续期重试（仍返回 200 匿名数据，不破坏旧客户端）。
 */
export function optionalAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    let accepted = false;
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = loadUser(payload);
      if (user && user.isActive && (payload.v ?? 0) === user.token_version) {
        req.user = user;
        touchOnline(user);
        accepted = true;
      }
    } catch {
      /* 无效 token 视为匿名 */
    }
    if (!accepted) {
      res.setHeader('X-Auth-Status', 'invalid');
    }
  }
  next();
}
