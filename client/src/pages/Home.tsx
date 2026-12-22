import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import * as api from '../api';
import type { Category, SortType, Website } from '../types';
import { useDebounce } from '../hooks/useDebounce';
import { useTheme } from '../store/theme';
import { toast } from '../store/toast';
import WebsiteCard from '../components/WebsiteCard';
import Brand from '../components/Brand';
import LoginModal from '../components/LoginModal';
import { isExtensionMode, getSiteBase, apiUrl } from '../config';
import { AUTH_CLEARED_EVENT, clearAuth } from '../utils/auth';

function tabCls(active: boolean) {
  return `shrink-0 rounded-full px-4 py-1.5 text-sm transition ${
    active
      ? 'bg-indigo-600 font-medium text-white'
      : 'bg-white text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
  }`;
}

const iconBtnCls =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-sm transition hover:opacity-80 dark:border-gray-700';
const menuItemCls =
  'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-gray-100 dark:hover:bg-gray-700';

/** 按 id 顺序重排列表（未匹配项过滤，保证完整性） */
function reorderList(list: Website[], ids: number[]): Website[] {
  const byId = new Map(list.map((w) => [w.id, w]));
  return ids.map((id) => byId.get(id)).filter((w): w is Website => Boolean(w));
}

/** 按 id 顺序重排列表（未匹配项过滤） */
function reorderByIds<T extends { id: number }>(list: T[], ids: number[]): T[] {
  const byId = new Map(list.map((x) => [x.id, x]));
  return ids.map((id) => byId.get(id)).filter((x): x is T => Boolean(x));
}

/** 可拖拽分类页签（横向） */
function SortableCategoryTab({
  category,
  active,
  onClick,
}: {
  category: Category;
  active: boolean;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: category.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className="shrink-0 touch-manipulation"
    >
      <button
        onClick={onClick}
        className={`${tabCls(active)} ${isDragging ? 'shadow-lg ring-2 ring-indigo-400' : ''}`}
      >
        {category.name}
      </button>
    </div>
  );
}

/**
 * 前台首页：分类页签 + 搜索 + 排序 + 卡片网格 + 访问计数 + 拖拽排序
 * 拖拽规则（v2.0）：登录后任意排序模式可拖拽，拖拽即切换"手动"并持久化；
 *                 搜索关键词非空时禁用拖拽。
 */
export default function Home() {
  const { dark, toggle } = useTheme();
  const [loggedIn, setLoggedIn] = useState<boolean>(() => Boolean(localStorage.getItem('token')));
  const [loginOpen, setLoginOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [activeCat, setActiveCat] = useState<number | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const [sort, setSort] = useState<SortType>(() =>
    localStorage.getItem('token') ? 'manual' : 'visit'
  );
  const [loading, setLoading] = useState(true);

  const debouncedKeyword = useDebounce(keyword, 300);
  const visitLock = useRef<Record<number, number>>({});
  const canDrag = loggedIn && !debouncedKeyword.trim();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  // 下拉/搜索悬浮层：点击外部 / Esc 关闭
  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (settingsRef.current && !settingsRef.current.contains(target)) {
        setSettingsOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, []);

  const sortOptions: [SortType, string][] = [
    ...(loggedIn ? ([['manual', '手动排序']] as [SortType, string][]) : []),
    ['visit', '按访问次数'],
    ['name', '按名称'],
    ['createdAt', '按添加时间'],
  ];

  // 登录态被清除（自动续期失败 / 登出）：同步回游客视图，隐藏手动排序并禁用拖拽
  useEffect(() => {
    const onAuthCleared = () => {
      setLoggedIn(false);
      setSort('visit');
    };
    window.addEventListener(AUTH_CLEARED_EVENT, onAuthCleared);
    return () => window.removeEventListener(AUTH_CLEARED_EVENT, onAuthCleared);
  }, []);

  useEffect(() => {
    api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
  }, []);

  // 加载网站列表
  const loadWebsites = () => {
    setLoading(true);
    api
      .getWebsites({
        categoryId: activeCat === 'all' ? undefined : activeCat,
        keyword: debouncedKeyword.trim() || undefined,
        sort,
      })
      .then((res) => setWebsites(res.data))
      .catch(() => setWebsites([]))
      .finally(() => setLoading(false));
  };

  useEffect(loadWebsites, [activeCat, debouncedKeyword, sort]);

  // 打开网站（当前标签跳转）+ 访问计数（sendBeacon 保底送达 + 300ms 防抖）
  const handleOpen = (w: Website) => {
    const now = Date.now();
    if (!visitLock.current[w.id] || now - visitLock.current[w.id] > 300) {
      visitLock.current[w.id] = now;
      if (typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(apiUrl(`/websites/${w.id}/visit`));
      } else {
        api.visitWebsite(w.id).catch(() => {});
      }
    }
    window.location.href = w.url;
  };

  // 拖拽结束：乐观更新 → 持久化 → 切换手动模式
  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const ids = websites.map((w) => w.id);
    const oldIndex = ids.indexOf(Number(active.id));
    const newIndex = ids.indexOf(Number(over.id));
    if (oldIndex === -1 || newIndex === -1) return;

    const nextIds = [...ids];
    nextIds.splice(oldIndex, 1);
    nextIds.splice(newIndex, 0, Number(active.id));

    // ① 乐观更新本地顺序
    setWebsites(reorderList(websites, nextIds));

    try {
      // ② 持久化（无 categoryId = 全局重排；有 = 分类内重排）
      await api.reorderWebsites(nextIds, activeCat === 'all' ? undefined : (activeCat as number));
      // ③ 非手动模式 → 自动切换并拉取权威顺序
      if (sort !== 'manual') setSort('manual');
      toast('排序已保存');
    } catch (err: any) {
      toast(err?.message || '排序保存失败', 'error');
      loadWebsites(); // 回滚：恢复服务端真实顺序
    }
  };

  // 关键词高亮
  const highlight = (text: string): ReactNode => {
    const kw = debouncedKeyword.trim();
    if (!kw) return text;
    const idx = text.toLowerCase().indexOf(kw.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="rounded bg-yellow-200 px-0.5 dark:bg-yellow-600">
          {text.slice(idx, idx + kw.length)}
        </mark>
        {text.slice(idx + kw.length)}
      </>
    );
  };

  // 扩展环境登录成功回调
  const handleLoginSuccess = () => {
    setLoggedIn(true);
    setSort('manual');
    setLoginOpen(false);
    api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
  };

  // 扩展环境退出登录：清空本地凭证并回到未登录状态
  const handleLogout = async () => {
    setSettingsOpen(false);
    try {
      await api.logout();
    } catch {
      // 令牌可能已失效，忽略服务端错误，本地照常清空
    }
    clearAuth();
    setLoggedIn(false);
    setSort('visit');
    loadWebsites();
    toast('已退出登录');
  };

  // 分类拖拽排序（仅当前用户视角，乐观更新 + 失败回滚）
  const handleCategoryDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = categories.map((c) => c.id);
    const oldIndex = ids.indexOf(Number(active.id));
    const newIndex = ids.indexOf(Number(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    const nextIds = [...ids];
    nextIds.splice(oldIndex, 1);
    nextIds.splice(newIndex, 0, Number(active.id));

    setCategories(reorderByIds(categories, nextIds)); // 乐观更新
    try {
      await api.reorderCategories(nextIds);
      toast('分类顺序已保存');
    } catch (err: any) {
      toast(err?.message || '分类排序保存失败', 'error');
      api.getCategories().then((res) => setCategories(res.data)).catch(() => {});
    }
  };

  const gridCls =
    'mt-6 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]';

  return (
    <div className="flex min-h-screen flex-col px-[60px] py-5 max-[480px]:px-4">
      {/* 顶栏：品牌 + 分类（横向滚动）+ 搜索 + 设置下拉 */}
      <header className="flex items-center gap-2">
        <h1 className="mr-10 shrink-0 text-xl font-bold">
          <Brand />
        </h1>

        {/* 分类栏（并入顶栏，横向滚动；登录后可拖拽排序） */}
        {loggedIn ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleCategoryDragEnd}
          >
            <SortableContext
              items={categories.map((c) => c.id)}
              strategy={horizontalListSortingStrategy}
            >
              <nav className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1">
                <button onClick={() => setActiveCat('all')} className={tabCls(activeCat === 'all')}>
                  全部
                </button>
                {categories.map((c) => (
                  <SortableCategoryTab
                    key={c.id}
                    category={c}
                    active={activeCat === c.id}
                    onClick={() => setActiveCat(c.id)}
                  />
                ))}
              </nav>
            </SortableContext>
          </DndContext>
        ) : (
          <nav className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1">
            <button onClick={() => setActiveCat('all')} className={tabCls(activeCat === 'all')}>
              全部
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveCat(c.id)}
                className={tabCls(activeCat === c.id)}
              >
                {c.name}
              </button>
            ))}
          </nav>
        )}

        {/* 搜索：悬浮弹出（不占用顶栏空间，✕ 关闭，点外部/Esc 关闭） */}
        <div ref={searchRef} className="relative shrink-0">
          <button onClick={() => setSearchOpen((v) => !v)} title="搜索" className={iconBtnCls}>
            {searchOpen ? '✕' : '🔍'}
          </button>
          {searchOpen && (
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setKeyword('');
                  setSearchOpen(false);
                }
              }}
              autoFocus
              placeholder="搜索网站..."
              className="absolute right-full top-1/2 z-50 mr-2 w-64 -translate-y-1/2 rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-xl outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-800"
            />
          )}
        </div>

        {/* 扩展环境：未登录时提供直接登录入口（不依赖设置下拉，便于发现） */}
        {isExtensionMode() && !loggedIn && (
          <button
            onClick={() => setLoginOpen(true)}
            title="登录"
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-sm font-medium text-indigo-600 transition hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
          >
            🔐 登录
          </button>
        )}

        {/* 设置下拉：排序 / 主题 / 管理后台 */}
        <div ref={settingsRef} className="relative shrink-0">
          <button
            onClick={() => setSettingsOpen((v) => !v)}
            title="设置"
            className={`${iconBtnCls} ${settingsOpen ? 'ring-2 ring-indigo-400' : ''}`}
          >
            ⚙️
          </button>
          {settingsOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-gray-200 bg-white p-2 shadow-xl dark:border-gray-700 dark:bg-gray-800">
              <p className="px-3 pb-1 pt-1 text-xs text-gray-400">排序方式</p>
              {sortOptions.map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => {
                    setSort(val);
                    setSettingsOpen(false);
                  }}
                  className={`${menuItemCls} ${
                    sort === val
                      ? 'bg-indigo-50 font-medium text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300'
                      : ''
                  }`}
                >
                  {sort === val ? '✓ ' : ''}
                  {label}
                </button>
              ))}

              <div className="my-1 border-t dark:border-gray-700" />

              <button onClick={toggle} className={menuItemCls}>
                {dark ? '☀️' : '🌙'} {dark ? '浅色模式' : '深色模式'}
              </button>

              <div className="my-1 border-t dark:border-gray-700" />

              {isExtensionMode() ? (
                loggedIn ? (
                  <>
                    <a
                      href={`${getSiteBase()}/admin`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setSettingsOpen(false)}
                      className={menuItemCls}
                    >
                      ⚙️ 管理后台
                    </a>
                    <button onClick={handleLogout} className={menuItemCls}>
                      🚪 退出登录
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => {
                      setLoginOpen(true);
                      setSettingsOpen(false);
                    }}
                    className={menuItemCls}
                  >
                    🔐 登录
                  </button>
                )
              ) : (
                <Link to="/admin" onClick={() => setSettingsOpen(false)} className={menuItemCls}>
                  ⚙️ 管理后台
                </Link>
              )}
            </div>
          )}
        </div>
      </header>

      
      {!loggedIn && (
        <p className="mt-3 text-xs text-gray-400">🔒 仅显示公开网站，登录后可查看私有网站</p>
      )}

      {/* 卡片网格（登录 + 无搜索词 → 可拖拽） */}
      {loading ? (
        <p className="mt-16 text-center text-gray-400">加载中...</p>
      ) : websites.length === 0 ? (
        <div className="mt-16 text-center">
          <p className="text-4xl">🗂️</p>
          <p className="mt-2 text-gray-400">
            没有找到相关网站{debouncedKeyword ? `（关键词：${debouncedKeyword}）` : ''}
          </p>
        </div>
      ) : canDrag ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={websites.map((w) => w.id)} strategy={rectSortingStrategy}>
            <div className={gridCls}>
              {websites.map((w) => (
                <WebsiteCard key={w.id} website={w} onOpen={handleOpen} highlight={highlight} sortable />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className={gridCls}>
          {websites.map((w) => (
            <WebsiteCard key={w.id} website={w} onOpen={handleOpen} highlight={highlight} />
          ))}
        </div>
      )}

      {/* 扩展环境登录弹窗 */}
      {isExtensionMode() && (
        <LoginModal
          open={loginOpen}
          onClose={() => setLoginOpen(false)}
          onSuccess={handleLoginSuccess}
        />
      )}

      {/* 页脚版权（仅 Web 版；备案号链接到工信部，新标签打开） */}
      {!isExtensionMode() && (
        <footer className="mt-auto pt-4 text-center text-xs text-gray-400">
          Copyright © {new Date().getFullYear()} 指南网.保留所有权利{' '}
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            粤ICP备17019608号-2
          </a>
        </footer>
      )}
    </div>
  );
}
