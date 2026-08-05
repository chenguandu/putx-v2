import { useEffect, useState, type FormEvent } from 'react';
import * as api from '../../api';
import type { Role, User } from '../../types';
import Modal from '../../components/Modal';
import { toast } from '../../store/toast';

const inputCls =
  'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

/** 管理后台 · 用户管理（仅管理员）：列表 + 创建 / 重置密码 / 禁用启用 / 删除 */
export default function AdminUsers() {
  const [users, setUsers] = useState<User[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ username: '', password: '', role: 'user' as Role });
  const [createError, setCreateError] = useState('');
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<User | null>(null);
  const currentId = Number(localStorage.getItem('userId'));

  const load = () => {
    api.getUsers().then((res) => setUsers(res.data)).catch(() => {});
  };
  useEffect(load, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (createForm.username.trim().length < 3) return setCreateError('用户名至少 3 个字符');
    if (createForm.password.length < 6) return setCreateError('密码至少 6 个字符');
    try {
      await api.createUser({
        username: createForm.username,
        password: createForm.password,
        role: createForm.role,
      });
      toast('用户已创建');
      setCreateOpen(false);
      setCreateForm({ username: '', password: '', role: 'user' });
      load();
    } catch (err: any) {
      setCreateError(err?.message || '创建失败');
    }
  };

  const resetPassword = async () => {
    if (!resetTarget) return;
    if (newPassword.length < 6) return setResetError('密码至少 6 个字符');
    try {
      await api.updateUser(resetTarget.id, { password: newPassword });
      toast('密码已重置');
      setResetTarget(null);
      setNewPassword('');
      setResetError('');
    } catch (err: any) {
      setResetError(err?.message || '重置失败');
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await api.updateUser(u.id, { isActive: u.isActive ? 0 : 1 });
      toast(u.isActive ? `已禁用 ${u.username}` : `已启用 ${u.username}`);
      load();
    } catch (err: any) {
      toast(err?.message || '操作失败', 'error');
    }
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    try {
      await api.deleteUser(confirmDelete.id);
      toast('用户已删除');
      load();
    } catch (err: any) {
      toast(err?.message || '删除失败', 'error');
    }
    setConfirmDelete(null);
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold">用户管理</h2>
        <button
          onClick={() => setCreateOpen(true)}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + 新增用户
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border dark:border-gray-700">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500 dark:bg-gray-800">
            <tr>
              <th className="px-4 py-3">用户名</th>
              <th className="px-4 py-3">角色</th>
              <th className="px-4 py-3">状态</th>
              <th className="px-4 py-3">网站数</th>
              <th className="px-4 py-3">创建时间</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3 font-medium">
                  {u.username}
                  {u.id === currentId && <span className="ml-1 text-xs text-gray-400">（我）</span>}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      u.role === 'admin'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                        : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {u.role === 'admin' ? '管理员' : '用户'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className={u.isActive ? 'text-emerald-600' : 'text-red-500'}>
                    {u.isActive ? '启用' : '禁用'}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-400">{u.websiteCount ?? 0}</td>
                <td className="px-4 py-3 text-gray-400">{u.createdAt}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => {
                      setResetTarget(u);
                      setNewPassword('');
                      setResetError('');
                    }}
                    className="mr-2 text-indigo-500 hover:underline"
                  >
                    重置密码
                  </button>
                  {u.id !== currentId && (
                    <>
                      <button onClick={() => toggleActive(u)} className="mr-2 text-amber-500 hover:underline">
                        {u.isActive ? '禁用' : '启用'}
                      </button>
                      <button onClick={() => setConfirmDelete(u)} className="text-red-500 hover:underline">
                        删除
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-400">
                  暂无用户
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* 新增用户 */}
      <Modal open={createOpen} title="新增用户" onClose={() => setCreateOpen(false)}>
        <form onSubmit={create} className="space-y-4">
          {createError && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{createError}</div>}
          <input
            value={createForm.username}
            onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
            placeholder="用户名（≥3 字符）"
            className={inputCls}
          />
          <input
            type="password"
            value={createForm.password}
            onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            placeholder="初始密码（≥6 字符）"
            className={inputCls}
          />
          <select
            value={createForm.role}
            onChange={(e) => setCreateForm({ ...createForm, role: e.target.value as Role })}
            className={inputCls}
          >
            <option value="user">用户</option>
            <option value="admin">管理员</option>
          </select>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              创建
            </button>
          </div>
        </form>
      </Modal>

      {/* 重置密码 */}
      <Modal open={resetTarget != null} title={`重置密码：${resetTarget?.username ?? ''}`} onClose={() => setResetTarget(null)}>
        <div className="space-y-4">
          {resetError && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{resetError}</div>}
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && resetPassword()}
            placeholder="新密码（≥6 字符）"
            className={inputCls}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setResetTarget(null)}
              className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
            >
              取消
            </button>
            <button
              onClick={resetPassword}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              保存
            </button>
          </div>
        </div>
      </Modal>

      {/* 删除确认 */}
      <Modal open={confirmDelete != null} title="删除用户" onClose={() => setConfirmDelete(null)}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          删除用户 <span className="font-semibold">{confirmDelete?.username}</span> 后，其名下
          <span className="font-semibold">私有网站将被删除</span>，公开网站将转移给管理员。确定删除？
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={() => setConfirmDelete(null)}
            className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
          >
            取消
          </button>
          <button
            onClick={doDelete}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            删除
          </button>
        </div>
      </Modal>
    </div>
  );
}
