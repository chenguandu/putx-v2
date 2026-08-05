import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Brand from '../src/components/Brand';
import * as api from '../src/api';
import { setApiBase } from '../src/config';
import '../src/index.css';

/** 扩展设置页：配置后端 API 地址与网站前台地址 */
function Options() {
  const [apiUrl, setApiUrl] = useState('http://localhost:3001');
  const [siteUrl, setSiteUrl] = useState('http://localhost:5173');
  const [status, setStatus] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    chrome.storage.local.get(['apiBase', 'siteBase']).then((s) => {
      if (s.apiBase) setApiUrl(s.apiBase);
      if (s.siteBase) setSiteUrl(s.siteBase);
    });
  }, []);

  const testConnection = async () => {
    setApiBase(apiUrl.trim());
    setTestResult(null);
    try {
      const res = await api.getAuthStatus();
      setTestResult({
        ok: true,
        msg: `连接成功（已初始化: ${res.data.initialized ? '是' : '否'}）`,
      });
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || '连接失败，请检查地址与后端状态' });
    }
  };

  const save = async () => {
    await chrome.storage.local.set({ apiBase: apiUrl.trim(), siteBase: siteUrl.trim() });
    setApiBase(apiUrl.trim());
    setStatus('✅ 已保存，重新打开新标签页生效');
    setTimeout(() => setStatus(''), 3000);
  };

  const inputCls =
    'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

  return (
    <div className="mx-auto max-w-md p-8">
      <h1 className="mb-1">
        <Brand size="lg" />
      </h1>
      <p className="mb-6 text-sm text-gray-500">扩展设置</p>

      <div className="space-y-5">
        <div>
          <label className="mb-1 block text-sm font-medium">后端 API 地址</label>
          <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">网站前台地址（管理后台跳转用）</label>
          <input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} className={inputCls} />
        </div>

        {testResult && (
          <div
            className={`rounded-lg px-3 py-2 text-sm ${
              testResult.ok
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'bg-red-50 text-red-600'
            }`}
          >
            {testResult.msg}
          </div>
        )}
        {status && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{status}</div>}

        <div className="flex gap-2">
          <button
            onClick={testConnection}
            className="rounded-lg border px-4 py-2 text-sm hover:opacity-80 dark:border-gray-600"
          >
            测试连接
          </button>
          <button
            onClick={save}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Options />);
