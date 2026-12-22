// ===== 本地认证凭证存取（localStorage 契约：token / refreshToken / role / userId） =====
// 说明：仅这 4 个 key 属于登录态，其余 key（如主题 theme）不受影响。

const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refreshToken';
const ROLE_KEY = 'role';
const USER_ID_KEY = 'userId';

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

/** 清除登录态（只清这 4 个 key，保留主题等其他本地数据） */
export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(USER_ID_KEY);
}
