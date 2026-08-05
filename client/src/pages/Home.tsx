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
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable';
import * as api from '../api';
import type { Category, SortType, Website } from '../types';
import { useDebounce } from '../hooks/useDebounce';
import { useTheme } from '../store/theme';
import { toast } from '../store/toast';
import WebsiteCard from '../components/WebsiteCard';
import Brand from '../components/Brand';

function tabCls(active: boolean) {
  return `shrink-0 rounded-full px-4 py-1.5 text-sm transition ${
    active
      ? 'bg-indigo-600 font-medium text-white'
      : 'bg-white text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
  }`;
}

/** 按 id 顺序重排列表（未匹配项过滤，保证完整性） */
function reorderList(list: Website[], ids: number[]): Website[] {
  const byId = new Map(list.map((w) => [w.id, w]));
  return ids.map((id) => byId.get(id)).filter((w): w is Website => Boolean(w));
}

/**
 * 前台首页：分类页签 + 搜索 + 排序 + 卡片网格 + 访问计数 + 拖拽排序
 * 拖拽规则（v2.0）：登录后任意排序模式可拖拽，拖拽即切换"手动"并持久化；
 *                 搜索关键词非空时禁用拖拽。
 */
export default function Home() {
  const { dark, toggle } = useTheme();
  const token = localStorage.getItem('token');
  const loggedIn = Boolean(token);

  const [categories, setCategories] = useState<Category[]>([]);
  const [websites, setWebsites] = useState<Website[]>([]);
  const [activeCat, setActiveCat] = useState<number | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const [sort, setSort] = useState<SortType>(loggedIn ? 'manual' : 'visit');
  const [loading, setLoading] = useState(true);

  const debouncedKeyword = useDebounce(keyword, 300);
  const visitLock = useRef<Record<number, number>>({});
  const canDrag = loggedIn && !debouncedKeyword.trim();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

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
        navigator.sendBeacon(`/api/websites/${w.id}/visit`);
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

  const gridCls =
    'mt-6 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]';

  return (
    <div className="min-h-screen px-[60px] py-5 max-[480px]:px-4">
      {/* 顶栏 */}
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">
          <Brand />
        </h1>
        <div className="flex-1" />
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="🔍 搜索网站..."
          className="w-64 rounded-lg border px-3 py-1.5 outline-none focus:ring-2 focus:ring-indigo-400 dark:border-gray-700 dark:bg-gray-800"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortType)}
          className="rounded-lg border px-2 py-1.5 text-sm outline-none dark:border-gray-700 dark:bg-gray-800"
        >
          {loggedIn && <option value="manual">手动排序</option>}
          <option value="visit">按访问次数</option>
          <option value="name">按名称</option>
          <option value="createdAt">按添加时间</option>
        </select>
        <button
          onClick={toggle}
          className="rounded-lg border px-3 py-1.5 text-sm hover:opacity-80 dark:border-gray-700"
        >
          {dark ? '☀️' : '🌙'}
        </button>
        <Link
          to="/admin"
          className="rounded-lg border px-3 py-1.5 text-sm hover:opacity-80 dark:border-gray-700"
        >
          ⚙️ 管理后台
        </Link>
      </header>

      {/* 分类页签 */}
      <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
        <button onClick={() => setActiveCat('all')} className={tabCls(activeCat === 'all')}>
          全部
        </button>
        {categories.map((c) => (
          <button key={c.id} onClick={() => setActiveCat(c.id)} className={tabCls(activeCat === c.id)}>
            {c.name}
          </button>
        ))}
      </div>

      {canDrag && (
        <p className="mt-3 text-xs text-gray-400">
          ✋ 已登录：拖拽卡片可调整{' '}
          {activeCat === 'all' ? '全局顺序' : '本分类内顺序'}，松手自动保存
        </p>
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
    </div>
  );
}
