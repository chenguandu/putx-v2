import { useToasts } from '../store/toast';

export default function ToastHost() {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[100] flex flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-lg px-4 py-2 text-sm text-white shadow-lg ${
            t.type === 'success' ? 'bg-emerald-600' : 'bg-red-500'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
