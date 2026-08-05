import { useEffect, useState, type FormEvent } from 'react';
import * as api from '../../api';
import type { Category, User, Website } from '../../types';
import Modal from '../../components/Modal';
import { toast } from '../../store/toast';

interface FormState {
  id?: number;
  name: string;
  url: string;
  categoryId: number | '';
  description: string;
  favicon: string;
  isPublic: boolean;
  visibleUserIds: number[];
}

const EMPTY: FormState = {
  name: '',
  url: '',
  categoryId: '',
  description: '',
  favicon: '',
  isPublic: false,
  visibleUserIds: [],
};
const inputCls =
  'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

/** 管理后台 · 网站管理：列表 + 新增/编辑弹窗（含可见性控制）+ 删除确认 */
export default function AdminWebsites() {
  const [websites, setWebsites] = useState<Website[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<number | ''>('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const isAdmin = localStorage.getItem('role') === 'admin';

  const load = () => {
    api
      .getWebsites({
        sort: 'createdAt',
        mine: isAdmin ? undefined : 1, // 普通用户后台仅查看自己添加的网站（含停用）
        includeDisabled: isAdmin ? 1 : undefined, // 管理员后台含停用网站
        ownerId: ownerFilter === '' ? undefined : ownerFilter,
      })
      .then((res) => setWebsites(res.data))
      .catch(() => {});
  };

  useEffect(() => {
    load();
    api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
    // 可见用户选择器（认证用户即可用）
    api.getUserOptions().then((res) => setUsers(res.data)).catch(() => {});
  }, [ownerFilter]);

  const toggleVisibleUser = (uid: number) => {
    setForm((f) => ({
      ...f,
      visibleUserIds: f.visibleUserIds.includes(uid)
        ? f.visibleUserIds.filter((x) => x !== uid)
        : [...f.visibleUserIds, uid],
    }));
  };

  const openCreate = () => {
    setForm(EMPTY);
    setError('');
    setOpen(true);
  };

  const openEdit = (w: Website) => {
    setForm({
      id: w.id,
      name: w.name,
      url: w.url,
      categoryId: w.categoryId ?? '',
      description: w.description ?? '',
      favicon: w.favicon ?? '',
      isPublic: w.isPublic === 1,
      visibleUserIds: w.visibleUserIds ?? [],
    });
    setError('');
    setOpen(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('网站名称必填');
    if (!/^https?:\/\/.+\..+/i.test(form.url.trim())) {
      return setError('网址格式非法，需以 http(s):// 开头');
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        url: form.url.trim(),
        categoryId: form.categoryId === '' ? null : Number(form.categoryId),
        description: form.description.trim() || undefined,
        favicon: form.favicon.trim() || undefined,
        isPublic: form.isPublic,
        visibleUserIds: form.visibleUserIds,
      };
      if (form.id) {
        await api.updateWebsite(form.id, payload);
        toast('网站已更新');
      } else {
        await api.createWebsite(payload);
        toast('网站已新增');
      }
      setOpen(false);
      load();
    } catch (err: any) {
      setError(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (confirmId == null) return;
    try {
      await api.deleteWebsite(confirmId);
      toast('网站已删除');
      load();
    } catch (err: any) {
      toast(err?.message || '删除失败', 'error');
    }
    setConfirmId(null);
  };

  const toggleEnabled = async (w: Website) => {
    try {
      await api.updateWebsite(w.id, { isEnabled: w.isEnabled ? false : true });
      toast(w.isEnabled ? `已停用：${w.name}` : `已启用：${w.name}`);
      load();
    } catch (err: any) {
      toast(err?.message || '操作失败', 'error');
    }
  };

  const visBadge = (w: Website) => {
    if (w.isPublic === 1) {
      return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">公开</span>;
    }
    if ((w.visibleUserIds?.length ?? 0) > 0) {
      return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-600 dark:bg-sky-900/40 dark:text-sky-300">授权 {w.visibleUserIds.length} 人</span>;
    }
    return <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-400">私有</span>;
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold">网站管理</h2>
          {isAdmin && (
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value === '' ? '' : Number(e.target.value))}
              className="rounded-lg border px-3 py-1.5 text-sm outline-none dark:border-gray-700 dark:bg-gray-800"
              title="按所有者过滤"
            >
              <option value="">全部用户</option>
              <option value="0">未归属</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username}
                </option>
              ))}
            </select>
          )}
        </div>
        <button
          onClick={openCreate}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + 新增网站
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border dark:border-gray-700">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500 dark:bg-gray-800">
            <tr>
              <th className="px-4 py-3">名称</th>
              <th className="px-4 py-3">网址</th>
              <th className="px-4 py-3">分类</th>
              <th className="px-4 py-3">所有者</th>
              <th className="px-4 py-3">可见性</th>
              <th className="px-4 py-3">状态</th>
              <th className="px-4 py-3">👁 次数</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {websites.map((w) => (
              <tr key={w.id}>
                <td className="max-w-[140px] truncate px-4 py-3 font-medium">{w.name}</td>
                <td className="max-w-[220px] truncate px-4 py-3 text-gray-500">{w.url}</td>
                <td className="px-4 py-3">
                  {w.categoryName ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300">
                      {w.categoryName}
                    </span>
                  ) : (
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-400">未分类</span>
                  )}
                </td>
                <td className="px-4 py-3">{w.ownerName ?? '—'}</td>
                <td className="px-4 py-3">{visBadge(w)}</td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => toggleEnabled(w)}
                    className={`rounded-full px-2 py-0.5 text-xs transition ${
                      w.isEnabled
                        ? 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-gray-200 text-gray-500 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-400'
                    }`}
                    title={w.isEnabled ? '点击停用' : '点击启用'}
                  >
                    {w.isEnabled ? '● 启用' : '○ 停用'}
                  </button>
                </td>
                <td className="px-4 py-3 text-gray-400">{w.visitCount}</td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => openEdit(w)} className="mr-2 text-indigo-500 hover:underline">
                    编辑
                  </button>
                  <button onClick={() => setConfirmId(w.id)} className="text-red-500 hover:underline">
                    删除
                  </button>
                </td>
              </tr>
            ))}
            {websites.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-gray-400">
                  暂无网站，点击右上角「新增网站」
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* 新增/编辑弹窗 */}
      <Modal open={open} title={form.id ? '编辑网站' : '新增网站'} onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>}
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="名称 *"
            className={inputCls}
          />
          <input
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
            placeholder="网址 *（https://...）"
            className={inputCls}
          />
          <select
            value={form.categoryId}
            onChange={(e) => setForm({ ...form, categoryId: e.target.value === '' ? '' : Number(e.target.value) })}
            className={inputCls}
          >
            <option value="">未分类</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="备注（可选）"
            className={inputCls}
          />
          <input
            value={form.favicon}
            onChange={(e) => setForm({ ...form, favicon: e.target.value })}
            placeholder="图标地址（留空默认 站点/favicon.ico，可填 http(s) 链接）"
            className={inputCls}
          />

          {/* 可见性控制 */}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isPublic}
              onChange={(e) => setForm({ ...form, isPublic: e.target.checked })}
              className="h-4 w-4 accent-indigo-600"
            />
            公开（所有人可见，含未登录访客）
          </label>
          {!form.isPublic && (
            <div>
              <p className="mb-1 text-sm text-gray-500">可见用户（不选则仅自己可见）</p>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border p-2 dark:border-gray-700">
                {users.length === 0 && <p className="py-1 text-xs text-gray-400">暂无可选用户</p>}
                {users.map((u) => (
                  <label key={u.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.visibleUserIds.includes(u.id)}
                      onChange={() => toggleVisibleUser(u.id)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    {u.username}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      </Modal>

      {/* 删除确认 */}
      <Modal open={confirmId != null} title="删除确认" onClose={() => setConfirmId(null)}>
        <p className="text-sm text-gray-600 dark:text-gray-300">确定要删除该网站吗？此操作不可恢复。</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={() => setConfirmId(null)}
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
