import { useEffect, useState, type FormEvent } from 'react';
import * as api from '../../api';
import type { Category, Website } from '../../types';
import Modal from '../../components/Modal';
import { toast } from '../../store/toast';

interface FormState {
  id?: number;
  name: string;
  url: string;
  categoryId: number | '';
  description: string;
}

const EMPTY: FormState = { name: '', url: '', categoryId: '', description: '' };
const inputCls =
  'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

/** 管理后台 · 网站管理：列表 + 新增/编辑弹窗 + 删除确认（AC-1/2/9） */
export default function AdminWebsites() {
  const [websites, setWebsites] = useState<Website[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const load = () => {
    api.getWebsites({ sort: 'createdAt' }).then((res) => setWebsites(res.data)).catch(() => {});
  };

  useEffect(() => {
    load();
    api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
  }, []);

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

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold">网站管理</h2>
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
              <th className="px-4 py-3">👁 次数</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {websites.map((w) => (
              <tr key={w.id}>
                <td className="max-w-[160px] truncate px-4 py-3 font-medium">{w.name}</td>
                <td className="max-w-[240px] truncate px-4 py-3 text-gray-500">{w.url}</td>
                <td className="px-4 py-3">
                  {w.categoryName ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300">
                      {w.categoryName}
                    </span>
                  ) : (
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-400">未分类</span>
                  )}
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
                <td colSpan={5} className="px-4 py-10 text-center text-gray-400">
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
