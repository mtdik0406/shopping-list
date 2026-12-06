import { onBeforeUnmount, onMounted, watch, type Ref } from "vue";

/**
 * open に合わせて <dialog> を showModal() で開閉する。
 * 外側を inert にし、Esc（端末によっては戻る操作）で閉じる部分はブラウザに任せる。
 * <dialog> には tabindex="-1" を付ける。
 */
export function useModalDialog(
  dialog: Readonly<Ref<HTMLDialogElement | null>>,
  open: Ref<boolean>,
): { onClose: () => void } {
  let opener: HTMLElement | null = null;

  function sync(value: boolean): void {
    const el = dialog.value;
    if (!el) return;
    if (value && !el.open) {
      opener =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      el.showModal();
      // 最初のボタンにフォーカスすると、Enter だけで取り消せない操作を確定できてしまう。
      el.focus();
    } else if (!value && el.open) {
      el.close();
    }
  }

  // ブラウザによっては閉じたときに呼び出し元へフォーカスを戻さないので、自前で戻す。
  function onClose(): void {
    open.value = false;
    opener?.focus();
    opener = null;
  }

  onMounted(() => {
    sync(open.value);
  });
  watch(open, sync);
  onBeforeUnmount(() => {
    if (dialog.value?.open) dialog.value.close();
  });

  return { onClose };
}
