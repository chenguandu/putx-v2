/** 根据网址生成 favicon 地址（Google s2 服务，前端加载失败回退首字母占位块） */
export function faviconFor(url) {
  try {
    const host = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
  } catch {
    return '';
  }
}
