import { readonly, shallowRef, watch } from "vue";
import { currentToast, toastLayer } from "./toast";

export interface ErrorNotice {
  id: number;
  /** 何が起きたか。 */
  title: string;
  /** なぜか、どうすればよいか。 */
  description: string | undefined;
  /** 出したときの最前面の層。0 は画面、それより上はモーダル（toast.ts の層）。 */
  layer: number;
}

const current = shallowRef<ErrorNotice | null>(null);
let nextId = 1;

/**
 * 失敗を、時間で消えない通知として最前面の画面かモーダルに出す（デジタル庁デザインシステムの、時間で消える通知を避ける指針）。
 * 同じ失敗を出し直すと、表示し直して焦点を移す。
 */
export function showError(title: string, description?: string): void {
  current.value = {
    id: nextId++,
    title,
    description,
    layer: toastLayer.value,
  };
}

/** 操作を始めるときに呼ぶ。前の失敗は、その操作の結果で古くなる。 */
export function clearError(): void {
  current.value = null;
}

// 次の知らせ（成功・押せない理由）を出したら、前の失敗は古いので消す。
watch(
  currentToast,
  (toast) => {
    if (toast) clearError();
  },
  { flush: "sync" },
);
// 出したモーダルを閉じたら消す。
watch(
  toastLayer,
  (layer) => {
    if (current.value && current.value.layer > layer) clearError();
  },
  { flush: "sync" },
);

export const currentError = readonly(current);
