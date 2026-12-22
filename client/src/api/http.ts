import axios from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import { getApiBase, isExtensionMode } from '../config';
import {
  clearAuth,
  getRefreshToken,
  getToken,
  needsTokenRefresh,
  setAccessToken,
  setRefreshToken,
} from '../utils/auth';

export const http = axios.create({ timeout: 10000 });

/** 当前 API 基址：扩展模式为绝对地址，网站端为相对 /api（与 vite 代理一致） */
function apiBaseUrl(): string {
  return getApiBase() ? `${getApiBase()}/api` : '/api';
}

/** 携带重试标记的请求配置（避免同一请求无限重试） */
interface RetriableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
}

/** 服务端是否给出了明确响应（用于区分"凭证被拒"与"纯网络错误"） */
function hasServerResponse(error: unknown): boolean {
  return Boolean((error as { response?: unknown } | null)?.response);
}

/** 登录态失效处理：清本地凭证 + 扩展内刷新页面 / 网站端跳转登录页 */
function handleAuthExpired(): void {
  clearAuth();
  if (isExtensionMode()) {
    window.location.reload();
  } else if (!window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }
}

// 请求拦截：动态基址（扩展=绝对地址，网站=相对 /api）
// + 请求前主动续期（公开接口 optionalAuth 对过期 token 返回 200 不触发 401，
//   因此必须在发请求前本地检查 exp，将过期 token 换成新 token 再发）
// + 自动附加 access token
http.interceptors.request.use(async (config) => {
  config.baseURL = apiBaseUrl();
  let token = getToken();
  const refreshToken = getRefreshToken();
  const url = config.url || '';

  // 仅对「有 token + 有 refreshToken + 即将过期或非法 + 非 /auth/* + 非重放」的请求预刷新
  if (
    token &&
    refreshToken &&
    !(config as RetriableConfig)._retried &&
    !url.startsWith('/auth/') &&
    token !== skipPreRefreshToken &&
    needsTokenRefresh(token)
  ) {
    try {
      token = await refreshOnce(); // 并发请求复用同一次刷新（single-flight）
    } catch (err) {
      // 服务端明确拒绝 refresh（含 40100/40102）→ 只清登录态、不跳转：
      // 公开接口以匿名身份继续请求（返回公开数据），受保护接口 401 后走原有跳转逻辑
      if (hasServerResponse(err)) {
        clearAuth();
      }
      // 纯网络错误保留原 token 由服务端裁决；登出竞态时 token 已被清空 → 匿名请求
      token = getToken();
    }
  }

  // 用 set/delete 而非直接赋值：重放请求（http.request(config)）会携带旧 header，
  // 直接赋值无法清除已失效的 Authorization
  const headers = config.headers;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else {
    headers.delete('Authorization');
  }
  return config;
});

// ===== 自动续期（single-flight）：并发 401 共用同一次刷新请求 =====
let refreshPromise: Promise<string> | null = null;

// 仅当刷新出的新 token 在本地仍被判定为「即将过期」（如客户端时钟大幅超前）时记录该 token，
// 跳过后续预刷新以防刷新风暴；正常刷新后置空，保证下一个过期周期仍能自动续期。
let skipPreRefreshToken: string | null = null;

/**
 * 用 refresh token 换取新的 access token，并写入本地。
 * 使用裸 axios 实例（不经过 http 拦截器），因此不会递归触发拦截逻辑。
 */
function refreshOnce(): Promise<string> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      throw new Error('缺少 refresh token');
    }
    const res = await axios.post(
      `${apiBaseUrl()}/auth/refresh`,
      { refreshToken },
      { timeout: 10000 }
    );
    const newToken: string | undefined = res.data?.data?.token;
    const newRefreshToken: string | undefined = res.data?.data?.refreshToken;
    if (!newToken) {
      throw new Error('刷新响应缺少 token');
    }
    // 竞态守卫：刷新期间用户已登出（clearAuth 清掉了 refreshToken）→ 丢弃本次刷新结果，
    // 不把新凭证写回本地（纯 Error 无 response，外层不会误触发清态/跳转）
    if (!getRefreshToken()) {
      throw new Error('刷新期间登录态已清除');
    }
    skipPreRefreshToken = needsTokenRefresh(newToken) ? newToken : null;
    setAccessToken(newToken);
    // 服务端每次刷新都会返回新的 refresh token：更新保存供后续刷新使用
    // （兼容旧后端：未返回时保留原 refresh token）
    if (newRefreshToken) {
      setRefreshToken(newRefreshToken);
    }
    return newToken;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

// 响应拦截：统一 401 处理（先尝试自动续期并重放原请求，续期失败才退出登录）
// 另：公开接口（optionalAuth）遇到服务端不认可的 token 时仍返回 200 匿名数据，
// 但会带 X-Auth-Status: invalid 头 → 此时先自动续期并用新 token 重放一次，避免悄悄退化为游客视图
function isAuthInvalidResponse(res: { headers?: unknown }): boolean {
  const headers = res.headers as
    | { get?: (name: string) => unknown; [key: string]: unknown }
    | undefined;
  if (!headers) return false;
  const value =
    typeof headers.get === 'function' ? headers.get('x-auth-status') : headers['x-auth-status'];
  return value === 'invalid';
}

http.interceptors.response.use(
  async (res) => {
    const config = res.config as RetriableConfig | undefined;
    const url = config?.url || '';
    if (
      isAuthInvalidResponse(res) &&
      config &&
      !config._retried &&
      getRefreshToken() &&
      !url.startsWith('/auth/')
    ) {
      config._retried = true;
      try {
        await refreshOnce();
        return http.request(config);
      } catch (refreshError) {
        // 服务端明确拒绝 refresh → 清登录态；纯网络错误保留登录态
        if (hasServerResponse(refreshError)) {
          clearAuth();
        }
        // 原响应已是匿名数据（公开接口），直接返回，避免多余请求
        return res.data;
      }
    }
    return res.data;
  },
  async (error) => {
    const status: number | undefined = error?.response?.status;
    const code: number | undefined = error?.response?.data?.code;
    const config = error?.config as RetriableConfig | undefined;

    // 非 401：保持原有透传（业务错误交由调用方处理）
    if (status !== 401) {
      return Promise.reject(error.response?.data ?? error);
    }

    // 账号被禁用（40102）：不尝试续期
    if (code === 40102) {
      handleAuthExpired();
      return Promise.reject(error.response?.data ?? error);
    }

    // access token 过期（40100）：有 refresh token 且未重试过 → 续期后重放一次
    if (code === 40100 && config && !config._retried && getRefreshToken()) {
      config._retried = true;
      try {
        await refreshOnce();
        return http.request(config);
      } catch (refreshError) {
        // 服务端明确拒绝 refresh（含 40100/40102）→ 登录态确实失效
        // 纯网络错误 → 保留登录态，便于网络恢复后继续使用
        if (hasServerResponse(refreshError)) {
          handleAuthExpired();
        }
        return Promise.reject(error.response?.data ?? error);
      }
    }

    // 其余 40100（无 refresh token 或已重试过）：按未登录处理
    if (code === 40100) {
      handleAuthExpired();
    }
    return Promise.reject(error.response?.data ?? error);
  }
);
