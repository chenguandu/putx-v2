import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../api';
import Brand from '../components/Brand';

/**
 * 初始化页：首次打开创建管理员账号，成功后自动登录（AC-11 / AC-14）
 */
export default function Setup() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (username.trim().length < 3) return setError('用户名至少 3 个字符');
    if (password.length < 6) return setError('密码至少 6 个字符');
    if (password !== confirm) return setError('两次输入的密码不一致');
    setLoading(true);
    try {
      const res = await api.setupAdmin(username, password);
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('role', res.data.admin.role);
      localStorage.setItem('userId', String(res.data.admin.id));
      navigate('/', { replace: true });
    } catch (err: any) {
      setError(err?.message || '创建失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl dark:bg-gray-800">
        <h1 className="text-center">
          <Brand size="lg" />
        </h1>
        <p className="mt-2 text-center text-sm text-gray-500">创建管理员账号以完成初始化</p>
        {error && <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>}
        <div className="mt-6 space-y-4">
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="用户名（≥3 字符）"
            className={inputCls}
            autoFocus
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="密码（≥6 字符）"
            className={inputCls}
          />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="确认密码"
            className={inputCls}
          />
          <button
            disabled={loading}
            className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? '创建中...' : '创建账号并开始使用'}
          </button>
        </div>
      </form>
    </div>
  );
}
