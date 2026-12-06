import { readonly, ref, shallowRef } from "vue";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  action: ToastAction | undefined;
}

const current = shallowRef<Toast | null>(null);
// 開いているモーダルの数。モーダルの外側は inert になり背面に隠れるので、トーストは最前面のモーダルの中に出す。
const layer = ref(0);
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

function durationMs(token: "--dur-toast" | "--dur-toast-undo"): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim();
  // ビルドで CSS を縮めると、3200ms は 3.2s などの別の書き方になる。
  const match = /^((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(ms|s)$/i.exec(value);
  if (!match?.[1] || !match[2])
    throw new Error(`${token} を読めない: "${value}"`);
  const scale = match[2].toLowerCase() === "s" ? 1000 : 1;
  return Math.round(Number(match[1]) * scale);
}

export function showToast(message: string, action?: ToastAction): void {
  const toast = { id: nextId++, message, action };
  const duration = durationMs(action ? "--dur-toast-undo" : "--dur-toast");
  clearTimeout(timer);
  current.value = toast;
  timer = setTimeout(() => {
    dismissToast(toast.id);
  }, duration);
}

export function dismissToast(id: number): void {
  if (current.value?.id !== id) return;
  clearTimeout(timer);
  current.value = null;
}

export function enterToastLayer(): number {
  return ++layer.value;
}

export function leaveToastLayer(): void {
  layer.value = Math.max(0, layer.value - 1);
}

export const currentToast = readonly(current);
export const toastLayer = readonly(layer);
