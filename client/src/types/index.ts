// ===== 数据对象（与后端 API 契约 v1.0 对齐） =====

export interface Website {
  id: number;
  name: string;
  url: string;
  categoryId: number | null;
  categoryName: string | null;
  description: string | null;
  favicon: string;
  visitCount: number;
  sortOrder: number;
  globalOrder: number;
  ownerId: number | null;
  ownerName: string | null;
  isPublic: number;
  isEnabled: number;
  visibleUserIds: number[];
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: number;
  name: string;
  sortOrder: number;
  websiteCount: number;
  createdAt: string;
}

export type Role = 'admin' | 'user';

export interface Admin {
  id: number;
  username: string;
  role: Role;
  createdAt: string;
}

export interface User {
  id: number;
  username: string;
  role?: Role;
  isActive?: number;
  websiteCount?: number;
  createdAt?: string;
}

export interface OnlineUser {
  userId: number;
  username: string;
  lastActiveAt: string;
  activeSeconds: number;
}

export type SortType = 'visit' | 'name' | 'createdAt' | 'manual';

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  locked?: boolean;
  lockedUntil?: string | null;
}
