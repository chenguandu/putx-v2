import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { JWT_SECRET } from '../config.js';

/** JWT 认证中间件：解析 Bearer token，注入 req.admin */
export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return next(new ApiError(401, 40100, '未登录或登录已过期'));
  }
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new ApiError(401, 40100, '未登录或登录已过期'));
  }
}
