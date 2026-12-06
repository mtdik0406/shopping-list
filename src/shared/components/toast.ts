import { readonly, shallowRef } from "vue";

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
let nextId = 1;

export function showToast(message: string, action?: ToastAction): void {
  current.value = { id: nextId++, message, action };
}

export function dismissToast(id: number): void {
  if (current.value?.id === id) current.value = null;
}

export const currentToast = readonly(current);
