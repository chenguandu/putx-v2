import axios from 'axios';
import { getApiBase, isExtensionMode } from '../config';

export const http = axios.create({ timeout: 10000 });

// 请求拦截：动态基址（扩展=绝对地址，网站=相对 /api）+ 自动附加 JWT
http.interceptors.request.use((config) => {
  config.baseURL = getApiBase() ? `${getApiBase()}/api` : '/api';
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// 响应拦截：统一 401 处理（扩展内刷新新标签页；网站内跳转登录页）
http.interceptors.response.use(
  (res) => res.data,
  (error) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    if (status === 401 && code === 40100) {
      localStorage.removeItem('token');
      localStorage.removeItem('role');
      localStorage.removeItem('userId');
      if (isExtensionMode()) {
        window.location.reload();
      } else if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error.response?.data ?? error);
  }
);
