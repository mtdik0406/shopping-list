import { readonly, shallowRef, watch } from "vue";
import { toastLayer } from "./toast";

export interface ErrorNotice {
  id: number;
  /** 何が起きたか。 */
  title: string;
  /** なぜか、どうすればよいか。 */
  description: string | undefined;
  /** 出す層。0 は画面、それより上はモーダル（toast.ts の層）。 */
  layer: number;
  /** 表示したときに焦点を移して読ませるか。 */
  focus: boolean;
}

const current = shallowRef<ErrorNotice | null>(null);
let nextId = 1;

/**
 * 失敗を、時間で消えない通知として最前面の画面かモーダルに出す（デジタル庁デザインシステムの、時間で消える通知を避ける指針）。
 * 利用者が今始めた操作の失敗でなければ focus: false にする。入力中の焦点を奪わないため。
 */
export function showError(
  title: string,
  description?: string,
  options?: { readonly focus?: boolean; readonly layer?: number },
): void {
  current.value = {
    id: nextId++,
    title,
    description,
    layer: options?.layer ?? toastLayer.value,
    focus: options?.focus ?? true,
  };
}

/** 利用者が新しい操作を始めるときに呼ぶ。前の失敗は、その操作の結果で古くなる。 */
export function clearError(): void {
  current.value = null;
}

/** 利用者がモーダルを閉じたら、その中の失敗を消す。 */
export function dismissErrorAt(layer: number): void {
  if (current.value?.layer === layer) clearError();
}

// アプリがモーダルを閉じた（相手の更新など）ときは、失敗を消さずに下の層へ移す。
watch(
  toastLayer,
  (layer) => {
    if (current.value && current.value.layer > layer)
      current.value = { ...current.value, layer };
  },
  { flush: "sync" },
);

export const currentError = readonly(current);
