import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ReactNode } from 'react';
import type { Website } from '../types';
import Favicon from './Favicon';

interface Props {
  website: Website;
  onOpen: (w: Website) => void;
  highlight: (text: string) => ReactNode;
  /** 是否启用拖拽排序（登录 + 手动/任意模式 + 无搜索词） */
  sortable?: boolean;
}

/**
 * 前台网站卡片：
 * - 点击 → 当前标签打开 + 计数（由父组件 handleOpen 处理）
 * - sortable → 支持拖拽排序（dnd-kit），拖起放大 + 阴影反馈
 */
export default function WebsiteCard({ website, onOpen, highlight, sortable = false }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: website.id,
    disabled: !sortable,
  });

  const dragHandle = sortable ? { ...attributes, ...listeners } : {};

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 50 : undefined,
      }}
      {...dragHandle}
      className="touch-manipulation"
    >
      <button
        onClick={() => onOpen(website)}
        className={`flex w-full flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm transition dark:border-gray-700 dark:bg-gray-800 ${
          isDragging
            ? 'scale-105 shadow-xl ring-2 ring-indigo-400'
            : 'hover:-translate-y-0.5 hover:shadow-lg'
        }`}
      >
        <div className="flex items-start justify-between">
          <Favicon name={website.name} url={website.url} favicon={website.favicon} />
          <span className="flex items-center gap-1 text-xs text-gray-400">
            {website.isPublic !== 1 && <span title="私有">🔒</span>}
            👁 {website.visitCount}
          </span>
        </div>
        <div className="min-w-0">
          <p className="truncate font-medium">{highlight(website.name)}</p>
          <p className="truncate text-xs text-gray-400">{website.description || website.url}</p>
        </div>
      </button>
    </div>
  );
}
