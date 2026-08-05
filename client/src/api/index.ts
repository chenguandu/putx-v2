import { http } from './http';
import type { ApiResponse, Admin, AuthStatus, Category, SortType, Website } from '../types';

// 类型化请求助手：响应拦截器已解包 AxiosResponse → ApiResponse，此处对齐类型
const get = <T>(url: string, params?: object) =>
  http.get(url, { params }) as unknown as Promise<ApiResponse<T>>;
const post = <T>(url: string, data?: object) =>
  http.post(url, data) as unknown as Promise<ApiResponse<T>>;
const put = <T>(url: string, data?: object) =>
  http.put(url, data) as unknown as Promise<ApiResponse<T>>;
const del = <T>(url: string) => http.delete(url) as unknown as Promise<ApiResponse<T>>;

// ===== 认证模块 =====
export const setupAdmin = (username: string, password: string) =>
  post<{ token: string; admin: Admin }>('/auth/setup', { username, password });

export const getAuthStatus = () => get<AuthStatus>('/auth/status');

export const login = (username: string, password: string) =>
  post<{ token: string; admin: Admin }>('/auth/login', { username, password });

export const logout = () => post<null>('/auth/logout');

export const getMe = () => get<Admin>('/auth/me');

// ===== 网站模块 =====
export const getWebsites = (params?: {
  categoryId?: number;
  keyword?: string;
  sort?: SortType;
}) => get<Website[]>('/websites', params);

export const createWebsite = (data: {
  name: string;
  url: string;
  categoryId?: number | null;
  description?: string;
}) => post<Website>('/websites', data);

export const updateWebsite = (
  id: number,
  data: Partial<{
    name: string;
    url: string;
    categoryId: number | null;
    description: string;
  }>
) => put<Website>(`/websites/${id}`, data);

export const deleteWebsite = (id: number) => del<null>(`/websites/${id}`);

// 拖拽排序持久化（全局 / 分类内，认证接口）
export const reorderWebsites = (orderedIds: number[], categoryId?: number) =>
  post<{ updated: number }>('/websites/reorder', { orderedIds, categoryId });

export const visitWebsite = (id: number) =>
  post<{ id: number; visitCount: number }>(`/websites/${id}/visit`);

// ===== 分类模块 =====
export const getCategories = () => get<Category[]>('/categories');

export const createCategory = (data: { name: string; sortOrder?: number }) =>
  post<Category>('/categories', data);

export const updateCategory = (id: number, data: { name?: string; sortOrder?: number }) =>
  put<Category>(`/categories/${id}`, data);

export const deleteCategory = (id: number) => del<null>(`/categories/${id}`);
