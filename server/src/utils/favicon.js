import { ApiError } from './errors.js';

/**
 * 解析网站图标（v6.1）：
 * ① 手动输入的 http/https 链接（非法 → 400）
 * ② 留空 → 默认 {站点域名根}/favicon.ico
 * 说明：前端渲染时若该地址加载失败，将回退 Google s2 自动生成，再失败回退首字母块
 */
export function resolveFavicon(url, manualFavicon) {
  const manual = typeof manualFavicon === 'string' ? manualFavicon.trim() : '';
  if (manual) {
    try {
      const u = new URL(manual);
      if (u.protocol === 'http:' || u.protocol === 'https:') return manual;
    } catch {
      /* fallthrough */
    }
    throw new ApiError(400, 40000, '图标地址格式非法，需以 http(s):// 开头');
  }
  try {
    return `${new URL(url).origin}/favicon.ico`;
  } catch {
    return '';
  }
}
