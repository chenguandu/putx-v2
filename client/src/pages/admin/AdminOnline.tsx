import { useEffect, useState } from 'react';
import * as api from '../../api';
import type { OnlineUser } from '../../types';
import Modal from '../../components/Modal';
import { toast } from '../../store/toast';

/** 管理后台 · 在线状态（仅管理员）：在线用户列表 + 踢下线 + 10s 轮询 */
export default function AdminOnline() {
  const [users, setUsers] = useState<OnlineUser[]>([]);
  const [confirmKick, setConfirmKick] = useState<OnlineUser | null>(null);

  const load = () => {
    api.getOnlineUsers().then((res) => setUsers(res.data)).catch(() => {});
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 10000); // 10s 自动刷新
    return () => window.clearInterval(t);
  }, []);

  const doKick = async () => {
    if (!confirmKick) return;
    try {
      await api.kickUser(confirmKick.userId);
      toast(`已踢下线：${confirmKick.username}`);
      load();
    } catch (err: any) {
      toast(err?.message || '踢下线失败', 'error');
    }
    setConfirmKick(null);
  };

  const fmtActive = (s: number) => {
    if (s < 60) return `${s} 秒`;
    if (s < 3600) return `${Math.floor(s / 60)} 分钟`;
    return `${(s / 3600).toFixed(1)} 小时`;
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-semibold">在线状态</h2>
        <button
          onClick={load}
          className="rounded-lg border px-3 py-1.5 text-sm hover:opacity-80 dark:border-gray-600"
        >
          🔄 刷新
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border dark:border-gray-700">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500 dark:bg-gray-800">
            <tr>
              <th className="px-4 py-3">用户名</th>
              <th className="px-4 py-3">最近活跃</th>
              <th className="px-4 py-3">在线时长</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {users.map((u) => (
              <tr key={u.userId}>
                <td className="px-4 py-3">
                  <span className="flex items-center gap-2 font-medium">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {u.username}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-400">
                  {new Date(u.lastActiveAt).toLocaleTimeString()}
                </td>
                <td className="px-4 py-3 text-gray-400">{fmtActive(u.activeSeconds)}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => setConfirmKick(u)}
                    className="text-red-500 hover:underline"
                  >
                    踢下线
                  </button>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-gray-400">
                  当前没有在线用户
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-400">
        💡 在线判定：最近 10 分钟内活跃（可配置）；每 10 秒自动刷新
      </p>

      {/* 踢下线确认 */}
      <Modal open={confirmKick != null} title="踢下线确认" onClose={() => setConfirmKick(null)}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          确定将 <span className="font-semibold">{confirmKick?.username}</span> 踢下线吗？
          该用户的已登录会话将立即失效（重新登录可恢复）。
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={() => setConfirmKick(null)}
            className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600"
          >
            取消
          </button>
          <button
            onClick={doKick}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            踢下线
          </button>
        </div>
      </Modal>
    </div>
  );
}
