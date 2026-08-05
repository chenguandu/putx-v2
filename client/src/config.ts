// ===== 运行环境配置：Web 应用 vs Chrome 扩展新标签页 =====
// 扩展通过 newtab.html 内联脚本设置 __PUTX_EXTENSION__，经 chrome.storage 配置后端/站点地址

declare global {
  interface Window {
    __PUTX_EXTENSION__?: boolean;
    __PUTX_SITE_BASE__?: string;
  }
}

let apiBase = '';

/** 设置后端 API 基址（扩展：chrome.storage 读取；网站端：空 = 走 vite 代理 /api） */
export function setApiBase(base: string) {
  apiBase = (base || '').replace(/\/+$/, '');
}

export function getApiBase() {
  return apiBase;
}

/** 是否运行于 Chrome 扩展新标签页 */
export function isExtensionMode() {
  return typeof window !== 'undefined' && Boolean(window.__PUTX_EXTENSION__);
}

/** 网站前台地址（扩展内"管理后台"链接跳转用） */
export function getSiteBase() {
  return (typeof window !== 'undefined' && window.__PUTX_SITE_BASE__) || 'http://localhost:5173';
}

/** 拼接 API 完整路径：扩展用绝对地址（跨域），网站端用相对 /api */
export function apiUrl(path: string) {
  return apiBase ? `${apiBase}/api${path}` : `/api${path}`;
}
