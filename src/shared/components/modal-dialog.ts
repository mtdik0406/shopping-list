import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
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
 * <dialog> には tabindex="-1" を付け、中に <AppToast :layer="layer" /> を置く。
 */
export function useModalDialog(
  dialog: Readonly<Ref<HTMLDialogElement | null>>,
  open: Ref<boolean>,
): { layer: Readonly<Ref<number>>; onClose: () => void } {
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

  // ブラウザによっては閉じたときに呼び出し元へフォーカスを戻さないので、自前で戻す。
  // 呼び出し元が分からないときは、閉じた dialog にフォーカスを残さない。
  function onClose(): void {
    release();
    open.value = false;
    if (opener) opener.focus();
    else dialog.value?.blur();
    opener = null;
  }

  onMounted(() => {
    sync(open.value);
  });
  watch(open, sync);
  onBeforeUnmount(() => {
    release();
    if (dialog.value?.open) dialog.value.close();
  });

  return { layer, onClose };
}
