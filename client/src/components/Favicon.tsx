import { useState } from 'react';

const PALETTE = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-rose-500',
  'bg-amber-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-teal-500',
  'bg-pink-500',
];

function hashColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0];
  }
}

function originOf(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function LetterBlock({ name }: { name: string }) {
  return (
    <span
      className={`${hashColor(name)} flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-white`}
    >
      {name[0]?.toUpperCase()}
    </span>
  );
}

/**
 * 网站图标三级回退（v6.1）：
 * ① 存储图标（手动或默认 {站点}/favicon.ico）
 * ② 加载失败 → Google s2 自动生成
 * ③ 再失败 → 首字母彩色块
 */
export default function Favicon({ name, url, favicon }: { name: string; url: string; favicon: string }) {
  const [stage, setStage] = useState(0); // 0=存储图标, 1=Google s2, 2=字母块

  if (stage >= 2) {
    return <LetterBlock name={name} />;
  }

  const origin = originOf(url);
  const sources = [
    favicon || (origin ? `${origin}/favicon.ico` : ''),
    `https://www.google.com/s2/favicons?domain=${hostOf(url)}&sz=64`,
  ];
  const src = sources[stage];
  if (!src) {
    return <LetterBlock name={name} />;
  }

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className="h-10 w-10 shrink-0 rounded-lg object-contain"
      onError={() => setStage((s) => s + 1)}
    />
  );
}
