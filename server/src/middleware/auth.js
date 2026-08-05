import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { ApiError } from '../utils/errors.js';
import { JWT_SECRET } from '../config.js';

function loadUser(payload) {
  return db
    .prepare('SELECT id, username, role, is_active AS isActive FROM users WHERE id = ?')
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
    req.user = user;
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

/** 可选认证：有效 token 注入 req.user，无效则匿名（用于公开接口的可见性过滤） */
export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = loadUser(payload);
      if (user && user.isActive) req.user = user;
    } catch {
      /* 无效 token 视为匿名 */
    }
  }
  next();
}
