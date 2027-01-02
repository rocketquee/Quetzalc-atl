import { useSyncExternalStore } from 'react';

export type ToastTone = 'jade' | 'gold' | 'cyan' | 'danger';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  createdAt: number;
}

export interface PushToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  durationMs?: number;
}

const MAX_VISIBLE_TOASTS = 4;
let toasts: ToastItem[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, number>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function dismissToast(id: string): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
  const next = toasts.filter((t) => t.id !== id);
  if (next.length !== toasts.length) {
    toasts = next;
    emit();
  }
}

export function pushToast(input: PushToastInput): string {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const item: ToastItem = {
    id,
    title: input.title,
    description: input.description,
    tone: input.tone ?? 'jade',
    createdAt: Date.now(),
  };

  const next = [item, ...toasts];
  if (next.length > MAX_VISIBLE_TOASTS) {
    const removed = next.slice(MAX_VISIBLE_TOASTS);
    for (const r of removed) {
      const t = timers.get(r.id);
      if (t !== undefined) {
        window.clearTimeout(t);
        timers.delete(r.id);
      }
    }
  }
  toasts = next.slice(0, MAX_VISIBLE_TOASTS);
  emit();

  const duration = input.durationMs ?? 3400;
  if (duration > 0 && typeof window !== 'undefined') {
    const timer = window.setTimeout(() => dismissToast(id), duration);
    timers.set(id, timer);
  }

  return id;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ToastItem[] {
  return toasts;
}

export function useToasts(): ToastItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
