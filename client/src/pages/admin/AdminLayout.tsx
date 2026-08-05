import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import * as api from '../../api';
import { toast } from '../../store/toast';
import Brand from '../../components/Brand';

const navCls = ({ isActive }: { isActive: boolean }) =>
  `block rounded-lg px-3 py-2 text-sm transition ${
    isActive
      ? 'bg-indigo-600 font-medium text-white'
      : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
  }`;

/**
 * 管理后台布局：登录守卫 + 侧边栏导航 + 登出（AC-13）
 */
export default function AdminLayout() {
  const token = localStorage.getItem('token');
  const role = localStorage.getItem('role');
  const navigate = useNavigate();

  if (!token) {
    return <Navigate to="/login?from=/admin" replace />;
  }

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      /* 忽略：无状态登出 */
    }
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('userId');
    toast('已退出登录');
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-56 shrink-0 flex-col border-r bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
        <h1 className="mb-6">
          <Brand size="md" />
          <p className="mt-1 text-xs text-gray-400">⚙️ 管理后台</p>
        </h1>
        <nav className="flex flex-1 flex-col gap-1">
          <NavLink to="/admin" end className={navCls}>
            🌐 网站管理
          </NavLink>
          <NavLink to="/admin/categories" className={navCls}>
            🗂️ 分类管理
          </NavLink>
          {role === 'admin' && (
            <>
              <NavLink to="/admin/users" className={navCls}>
                👥 用户管理
              </NavLink>
              <NavLink to="/admin/online" className={navCls}>
                🟢 在线状态
              </NavLink>
            </>
          )}
          <NavLink to="/" className={navCls}>
            🏠 返回前台
          </NavLink>
        </nav>
        <button
          onClick={handleLogout}
          className="rounded-lg px-3 py-2 text-left text-sm text-red-500 transition hover:bg-red-50 dark:hover:bg-red-900/30"
        >
          退出登录
        </button>
      </aside>
      <main className="flex-1 p-6">
        <Outlet />
      </main>
    </div>
  );
}
