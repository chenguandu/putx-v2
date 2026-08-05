import { useSyncExternalStore } from 'react';

type ToastMsg = { id: number; text: string; type: 'success' | 'error' };

let toasts: ToastMsg[] = [];
let listeners: Array<() => void> = [];
let seq = 0;

function emit() {
  listeners.forEach((l) => l());
}

/** 轻量全局 Toast（pub/sub + useSyncExternalStore） */
export function toast(text: string, type: 'success' | 'error' = 'success') {
  const id = ++seq;
  toasts = [...toasts, { id, text, type }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, 2500);
}

export function useToasts() {
  return useSyncExternalStore(
    (cb) => {
      listeners.push(cb);
      return () => {
        listeners = listeners.filter((l) => l !== cb);
      };
    },
    () => toasts
  );
}
