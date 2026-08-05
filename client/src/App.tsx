import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import * as api from './api';
import type { AuthStatus } from './types';
import Home from './pages/Home';
import Setup from './pages/Setup';
import Login from './pages/Login';
import AdminLayout from './pages/admin/AdminLayout';
import AdminWebsites from './pages/admin/AdminWebsites';
import AdminCategories from './pages/admin/AdminCategories';
import AdminUsers from './pages/admin/AdminUsers';
import AdminOnline from './pages/admin/AdminOnline';
import ToastHost from './components/ToastHost';

/**
 * 应用入口：启动时读取系统状态，未初始化强制走初始化页（AC-11/12）
 */
export default function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);

  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => setStatus(res.data))
      .catch(() => setStatus({ initialized: true, authenticated: false }));
  }, []);

  if (!status) {
    return <div className="flex min-h-screen items-center justify-center text-gray-400">加载中...</div>;
  }

  return (
    <>
      <Routes>
        <Route path="/" element={status.initialized ? <Home /> : <Navigate to="/setup" replace />} />
        <Route
          path="/setup"
          element={status.initialized ? <Navigate to="/" replace /> : <Setup />}
        />
        <Route
          path="/login"
          element={status.initialized ? <Login /> : <Navigate to="/setup" replace />}
        />
        <Route
          path="/admin"
          element={status.initialized ? <AdminLayout /> : <Navigate to="/setup" replace />}
        >
          <Route index element={<AdminWebsites />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="online" element={<AdminOnline />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastHost />
    </>
  );
}
