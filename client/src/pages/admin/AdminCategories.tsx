import { useEffect, useState } from 'react';
import * as api from '../../api';
import type { Category } from '../../types';
import Modal from '../../components/Modal';
import { toast } from '../../store/toast';

const inputCls =
  'w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-900';

/** 管理后台 · 分类管理：新增/重命名/删除（删除后网站归入未分类，AC-4） */
export default function AdminCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<Category | null>(null);
  const [editName, setEditName] = useState('');
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const load = () => {
    api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
  };

  useEffect(load, []);

  const add = async () => {
    if (!newName.trim()) return;
    try {
      await api.createCategory({ name: newName.trim() });
      toast('分类已新增');
      setNewName('');
      load();
    } catch (err: any) {
      toast(err?.message || '新增失败', 'error');
    }
  };

  const saveEdit = async () => {
    if (!editing || !editName.trim()) return;
    try {
      await api.updateCategory(editing.id, { name: editName.trim() });
      toast('分类已更新');
      setEditing(null);
      load();
    } catch (err: any) {
      toast(err?.message || '更新失败', 'error');
    }
  };

  const doDelete = async () => {
    if (confirmId == null) return;
    try {
      await api.deleteCategory(confirmId);
      toast('分类已删除，其下网站归入未分类');
      load();
    } catch (err: any) {
      toast(err?.message || '删除失败', 'error');
    }
    setConfirmId(null);
  };

  return (
    <div>
      <h2 className="mb-6 text-lg font-semibold">分类管理</h2>

      <div className="mb-4 flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="新增分类名称，回车创建"
          className={`${inputCls} w-72`}
        />
        <button
          onClick={add}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          + 新增分类
        </button>
      </div>

      <div className="space-y-2">
        {categories.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between rounded-xl border px-4 py-3 dark:border-gray-700"
          >
            <div className="flex items-center gap-3">
              <span className="font-medium">{c.name}</span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500 dark:bg-gray-700 dark:text-gray-300">
                {c.websiteCount} 个网站
              </span>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setEditing(c);
                  setEditName(c.name);
                }}
                className="text-sm text-indigo-500 hover:underline"
              >
                编辑
              </button>
              <button onClick={() => setConfirmId(c.id)} className="text-sm text-red-500 hover:underline">
                删除
              </button>
            </div>
          </div>
        ))}
        {categories.length === 0 && <p className="py-10 text-center text-gray-400">暂无分类</p>}
      </div>

      {/* 重命名弹窗 */}
      <Modal open={editing != null} title="重命名分类" onClose={() => setEditing(null)}>
        <div className="space-y-4">
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
            autoFocus
            placeholder="分类名称"
            className={inputCls}
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setEditing(null)}
              className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
            >
              取消
            </button>
            <button
              onClick={saveEdit}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              保存
            </button>
          </div>
        </div>
      </Modal>

      {/* 删除确认 */}
      <Modal open={confirmId != null} title="删除确认" onClose={() => setConfirmId(null)}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          删除该分类后，其下{' '}
          <span className="font-semibold">
            {categories.find((c) => c.id === confirmId)?.websiteCount ?? 0}
          </span>{' '}
          个网站将归入「未分类」。确定删除？
        </p>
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
