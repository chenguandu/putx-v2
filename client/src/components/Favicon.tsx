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

/** 网站图标：优先后端 favicon，缺失时按 URL 派生，失败回退首字母占位块 */
export default function Favicon({ name, url, favicon }: { name: string; url: string; favicon: string }) {
  const [failed, setFailed] = useState(false);
  const src = favicon || `https://www.google.com/s2/favicons?domain=${hostOf(url)}&sz=64`;

  if (failed || !src) {
    return (
      <span
        className={`${hashColor(name)} flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-white`}
      >
        {name[0]?.toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className="h-10 w-10 shrink-0 rounded-lg object-contain"
      onError={() => setFailed(true)}
    />
  );
}
