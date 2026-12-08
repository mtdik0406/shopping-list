import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { dismissErrorAt } from "./error-notice";
import { enterToastLayer, leaveToastLayer } from "./toast";

// Safari はボタンを押してもフォーカスを移さないので、押された要素を呼び出し元として覚える。
let lastPressed: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target;
      lastPressed =
        target instanceof Element
          ? target.closest<HTMLElement>("button, a[href], [tabindex]")
          : null;
    },
    { capture: true },
  );
}

function findOpener(): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  return lastPressed?.isConnected ? lastPressed : null;
}

/**
 * open に合わせて <dialog> を showModal() で開閉する。
 * 外側を inert にし、Esc（端末によっては戻る操作）で閉じる部分はブラウザに任せる。
 * <dialog> には tabindex="-1" を付け、中に <AppToast :layer="layer" /> と <ErrorNotice :layer="layer" /> を置く。
 * 利用者が閉じる操作は dismiss を呼ぶ。中の失敗も消す（アプリが閉じたときは、失敗を下の層へ移す）。
 */
export function useModalDialog(
  dialog: Readonly<Ref<HTMLDialogElement | null>>,
  open: Ref<boolean>,
): {
  layer: Readonly<Ref<number>>;
  onClose: () => void;
  dismiss: () => void;
} {
  const layer = ref(0);
  let opener: HTMLElement | null = null;

  function release(): void {
    if (layer.value === 0) return;
    layer.value = 0;
    leaveToastLayer();
  }

  function sync(value: boolean): void {
    const el = dialog.value;
    if (!el) return;
    if (value && !el.open) {
      opener = findOpener();
      el.showModal();
      layer.value = enterToastLayer();
      // 最初のボタンにフォーカスすると、Enter だけで取り消せない操作を確定できてしまう。
      el.focus();
    } else if (!value && el.open) {
      // close イベントを待たずに層を下げる。待つ間に出した失敗が、閉じたモーダルの層に付いて消えないようにする。
      release();
      el.close();
    }
  }

  function dismiss(): void {
    dismissErrorAt(layer.value);
    open.value = false;
  }

  // ブラウザによっては閉じたときに呼び出し元へフォーカスを戻さないので、自前で戻す。
  // 呼び出し元が分からないときは、閉じた dialog にフォーカスを残さない。
  // close イベントは後から届くので、その間に焦点が外へ移っていたら（確定した操作の失敗の通知など）戻さない。
  function onClose(): void {
    release();
    open.value = false;
    const active = document.activeElement;
    const focusLeft =
      active instanceof HTMLElement &&
      active !== document.body &&
      !dialog.value?.contains(active);
    if (!focusLeft) {
      if (opener) opener.focus();
      else dialog.value?.blur();
    }
    opener = null;
  }

  // Esc・Android の戻る操作は、利用者が閉じる操作。
  function onCancel(): void {
    dismissErrorAt(layer.value);
  }

  onMounted(() => {
    dialog.value?.addEventListener("cancel", onCancel);
    sync(open.value);
  });
  watch(open, sync);
  onBeforeUnmount(() => {
    release();
    if (dialog.value?.open) dialog.value.close();
  });

  return { layer, onClose, dismiss };
}
