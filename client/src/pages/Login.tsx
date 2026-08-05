import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as api from '../api';
import Brand from '../components/Brand';

/**
 * 登录页（AC-13）：未登录访问后台 → 401 拦截器跳转本页，?from= 记录来源
 * 锁定策略（v3.0）：连续错 5 次锁 10 分钟，指数递增，>10 次锁 1 天；
 *                 锁定期间禁用表单并倒计时（服务端为准，localStorage 不缓存状态）
 */
export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [remainSec, setRemainSec] = useState(0);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    },
    []
  );

  // 锁定倒计时（服务端 lockedUntil 为准）
  const startCountdown = (untilMs: number) => {
    setLocked(true);
    const tick = () => {
      const remain = Math.max(0, Math.ceil((untilMs - Date.now()) / 1000));
      setRemainSec(remain);
      if (remain <= 0) {
        if (timerRef.current) window.clearInterval(timerRef.current);
        setLocked(false);
        setRemainSec(0);
      }
    };
    tick();
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(tick, 1000);
  };

  const fmt = (s: number) => `${Math.floor(s / 60)} 分 ${s % 60} 秒`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) return setError('请输入用户名和密码');
    setLoading(true);
    try {
      const res = await api.login(username, password);
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('role', res.data.admin.role);
      localStorage.setItem('userId', String(res.data.admin.id));
      navigate(params.get('from') || '/admin', { replace: true });
    } catch (err: any) {
      if (err?.code === 42901 && err?.data?.lockedUntil) {
        startCountdown(new Date(err.data.lockedUntil).getTime());
      } else if (err?.code === 40101) {
        const hint = err?.data?.remainingAttempts
          ? `（再错 ${err.data.remainingAttempts} 次将锁定）`
          : '';
        setError(`${err.message || '用户名或密码错误'}${hint}`);
      } else {
        setError(err?.message || '登录失败，请重试');
      }
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900 disabled:opacity-60';
  const disabled = locked || loading;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl dark:bg-gray-800">
        <h1 className="text-center">
          <Brand size="lg" />
        </h1>
        <p className="mt-2 text-center text-sm text-gray-500">管理后台登录</p>

        {locked ? (
          <div className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-center text-sm text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
            🔒 尝试次数过多，请 {fmt(remainSec)} 后重试
          </div>
        ) : (
          error && (
            <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
          )
        )}

        <div className="mt-6 space-y-4">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="用户名"
            className={inputCls}
            disabled={disabled}
            autoFocus
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="密码"
            className={inputCls}
            disabled={disabled}
          />
          <button
            disabled={disabled}
            className="w-full rounded-lg bg-slate-700 py-2.5 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {loading ? '登录中...' : locked ? `锁定中（${fmt(remainSec)}）` : '登 录'}
          </button>
        </div>
      </form>
    </div>
  );
}
