interface Props {
  size?: 'sm' | 'md' | 'lg';
}

/** 品牌「PutX.cn」：主文字 PutX + 右下角 .cn 角标（深浅主题均可读） */
export default function Brand({ size = 'md' }: Props) {
  const main = size === 'lg' ? 'text-3xl' : size === 'md' ? 'text-xl' : 'text-base';
  const badge = size === 'lg' ? 'text-sm' : size === 'md' ? 'text-[18px]' : 'text-[14px]';
  const offset = size === 'lg' ? '-right-8' : size === 'md' ? '-right-6' : '-right-5';
  return (
    <span className={`relative font-bold ${main}`}>
      PutX
      <span
        className={`absolute ${offset} bottom-0 leading-none font-medium ${badge} text-indigo-500 dark:text-indigo-400`}
      >
        .cn
      </span>
    </span>
  );
}
