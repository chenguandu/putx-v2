import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Home from '../src/pages/Home';
import ToastHost from '../src/components/ToastHost';
import { setApiBase } from '../src/config';
import '../src/index.css';

// 标记扩展环境（模块脚本，不受 MV3 CSP 内联限制；须在组件渲染前设置）
window.__PUTX_EXTENSION__ = true;
window.__PUTX_SITE_BASE__ = 'http://localhost:5173'; // 默认值，随后从 storage 覆盖

/**
 * 扩展新标签页：复用网站前台首页（布局交互不变），
 * 从 chrome.storage 读取后端/站点地址后渲染。
 */
function NewTabApp() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const init = async () => {
      try {
        const stored = await chrome.storage.local.get(['apiBase', 'siteBase']);
        setApiBase(stored.apiBase || 'http://localhost:3001');
        window.__PUTX_SITE_BASE__ = stored.siteBase || 'http://localhost:5173';
      } catch {
        // storage 异常时回退默认值，保证页面可用
        setApiBase('http://localhost:3001');
      }
      setReady(true);
    };
    init();
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center text-gray-400">加载中...</div>
    );
  }
  return (
    <>
      <Home />
      <ToastHost />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NewTabApp />
  </StrictMode>
);
