import { ApiError } from './errors.js';

/** 初始化/登录参数校验（用户名 ≥3 字符，密码 ≥6 字符） */
export function assertAuthPayload(username, password) {
  if (typeof username !== 'string' || username.trim().length < 3) {
    throw new ApiError(400, 40000, '用户名至少 3 个字符');
  }
  if (username.trim().length > 50) {
    throw new ApiError(400, 40000, '用户名最长 50 个字符');
  }
  if (typeof password !== 'string' || password.length < 6) {
    throw new ApiError(400, 40000, '密码至少 6 个字符');
  }
  if (password.length > 128) {
    throw new ApiError(400, 40000, '密码最长 128 个字符');
  }
}

/** URL 格式校验：必须 http(s) 协议且可被 URL 解析 */
export function isValidUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return false;
  }
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
