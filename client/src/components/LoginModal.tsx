import { useState, type FormEvent } from 'react';
import * as api from '../api';
import Modal from './Modal';
import { toast } from '../store/toast';

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

/** 登录弹窗（扩展新标签页未登录时使用，与网站端同一账号同一后端） */
export default function LoginModal({ open, onClose, onSuccess }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
      toast('登录成功');
      onSuccess();
    } catch (err: any) {
      if (err?.code === 42901) {
        setError('尝试次数过多，请稍后再试');
      } else {
        setError(err?.message || '登录失败，请重试');
      }
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

  return (
    <Modal open={open} title="登录 PutX.cn" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>}
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="用户名"
          className={inputCls}
          autoFocus
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="密码"
          className={inputCls}
        />
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
