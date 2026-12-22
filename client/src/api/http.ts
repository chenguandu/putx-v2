import axios from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import { getApiBase, isExtensionMode } from '../config';
import { clearAuth, getRefreshToken, getToken, setAccessToken } from '../utils/auth';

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

// 请求拦截：动态基址（扩展=绝对地址，网站=相对 /api）+ 自动附加 access token
http.interceptors.request.use((config) => {
  config.baseURL = apiBaseUrl();
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ===== 自动续期（single-flight）：并发 401 共用同一次刷新请求 =====
let refreshPromise: Promise<string> | null = null;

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
    if (!newToken) {
      throw new Error('刷新响应缺少 token');
    }
    // 竞态守卫：刷新期间用户已登出（clearAuth 清掉了 refreshToken）→ 丢弃本次刷新结果，
    // 不把新 access token 写回本地（纯 Error 无 response，外层不会误触发清态/跳转）
    if (!getRefreshToken()) {
      throw new Error('刷新期间登录态已清除');
    }
    setAccessToken(newToken);
    return newToken;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

// 响应拦截：统一 401 处理（先尝试自动续期并重放原请求，续期失败才退出登录）
http.interceptors.response.use(
  (res) => res.data,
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
