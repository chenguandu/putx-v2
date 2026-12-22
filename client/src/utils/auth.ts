// ===== 本地认证凭证存取（localStorage 契约：token / refreshToken / role / userId） =====
// 说明：仅这 4 个 key 属于登录态，其余 key（如主题 theme）不受影响。

const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refreshToken';
const ROLE_KEY = 'role';
const USER_ID_KEY = 'userId';

/** 提前刷新窗口上限（毫秒）：短 TTL 时按 token 有效期的 20% 缩小，避免刚开始就判定过期 */
const REFRESH_SKEW_MS = 45_000;
/** 提前刷新窗口占 token 有效期的最大比例 */
const REFRESH_SKEW_RATIO = 0.2;

/** 登录态被清除时派发的事件名（供页面同步游客 UI，如首页隐藏手动排序/禁用拖拽） */
export const AUTH_CLEARED_EVENT = 'auth:cleared';

/** setAuth 入参：登录 / 初始化成功响应中的 data */
export interface AuthPayload {
  token: string;
  refreshToken?: string;
  admin: { id: number; role: string };
}

/** 读取当前 access token（未登录返回 null） */
export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

/** 读取 refresh token（旧版本登录态无此 key，返回 null） */
export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

/** 写入登录态：token / refreshToken / role / userId（refreshToken 缺省时不覆盖旧值） */
export function setAuth(data: AuthPayload): void {
  localStorage.setItem(TOKEN_KEY, data.token);
  if (data.refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, data.refreshToken);
  }
  localStorage.setItem(ROLE_KEY, data.admin.role);
  localStorage.setItem(USER_ID_KEY, String(data.admin.id));
}

/** 仅更新 access token（自动续期成功后写入新 token） */
export function setAccessToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

/** 更新 refresh token（刷新接口返回新 refresh token 后写入，供后续续期使用） */
export function setRefreshToken(refreshToken: string): void {
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

interface JwtPayload {
  exp?: unknown;
  iat?: unknown;
}

/** 解析 JWT 载荷（仅读取 exp/iat，不做安全校验）；格式异常 / 非三段返回 null */
function decodeTokenPayload(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as unknown;
    return payload && typeof payload === 'object' ? (payload as JwtPayload) : null;
  } catch {
    return null;
  }
}

/**
 * 解析 JWT 的过期时间（毫秒时间戳）。
 * 仅用于本地预判续期时机，不做安全校验；格式异常 / 非三段 / 无 exp 均返回 null。
 */
export function parseTokenExpMs(token: string): number | null {
  const payload = decodeTokenPayload(token);
  if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return null;
  }
  return payload.exp * 1000;
}

/** 按 exp/iat 与提前量判断是否即将过期 */
function isExpiring(exp: number, iat: unknown, skewMs?: number): boolean {
  let skew = skewMs;
  if (skew === undefined) {
    skew = REFRESH_SKEW_MS;
    if (typeof iat === 'number' && Number.isFinite(iat) && exp > iat) {
      skew = Math.min(REFRESH_SKEW_MS, Math.max(0, (exp - iat) * 1000 * REFRESH_SKEW_RATIO));
    }
  }
  return exp * 1000 - Date.now() <= skew;
}

/** token 是否即将过期（或已过期）；解析不出 exp 时返回 false，交由服务端 401 兜底 */
export function isTokenExpiring(token: string, skewMs?: number): boolean {
  const payload = decodeTokenPayload(token);
  const exp = payload?.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return false;
  return isExpiring(exp, payload?.iat, skewMs);
}

/**
 * token 是否需要主动续期：无法解析（非法/损坏 token）或即将过期。
 * 提前量默认取 min(45s, token 有效期 × 20%)，短 TTL（如联调 2s/30s）时也能正常预刷新。
 */
export function needsTokenRefresh(token: string, skewMs?: number): boolean {
  const payload = decodeTokenPayload(token);
  const exp = payload?.exp;
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return true;
  return isExpiring(exp, payload?.iat, skewMs);
}

/** 清除登录态（只清这 4 个 key，保留主题等其他本地数据），并通知页面同步 UI */
export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(USER_ID_KEY);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_CLEARED_EVENT));
  }
}
