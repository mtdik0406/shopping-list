import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";
import {
  clearError,
  currentError,
  showError,
} from "@/shared/components/error-notice";
import {
  enterToastLayer,
  leaveToastLayer,
  showToast,
} from "@/shared/components/toast";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  clearError();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function focusedText() {
  return document.activeElement?.textContent ?? "";
}

describe("失敗の通知", () => {
  it("時間では消えず、焦点を移し、読み上げで割り込まない", async () => {
    const wrapper = mount(ErrorNotice, {
      props: { layer: 0 },
      attachTo: document.body,
    });
    showError("保存できませんでした", "オフラインのため使えません");
    await nextTick();
    vi.advanceTimersByTime(60_000);
    await nextTick();

    expect(wrapper.text()).toContain("保存できませんでした");
    expect(wrapper.text()).toContain("オフラインのため使えません");
    expect(focusedText()).toContain("保存できませんでした");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.find("[aria-live]").exists()).toBe(false);
    wrapper.unmount();
  });

  it("同じ失敗をもう一度出すと、焦点を移し直す", async () => {
    const wrapper = mount(ErrorNotice, {
      props: { layer: 0 },
      attachTo: document.body,
    });
    showError("保存できませんでした");
    await nextTick();
    (document.activeElement as HTMLElement).blur();

    showError("保存できませんでした");
    await nextTick();
    expect(focusedText()).toContain("保存できませんでした");
    wrapper.unmount();
  });

  it("利用者が始めていない失敗は、入力中の焦点を奪わない", async () => {
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    const wrapper = mount(ErrorNotice, {
      props: { layer: 0 },
      attachTo: document.body,
    });
    showError("読み込めませんでした", undefined, { focus: false });
    await nextTick();

    expect(wrapper.text()).toContain("読み込めませんでした");
    expect(document.activeElement).toBe(input);
    wrapper.unmount();
  });

  it("関係のない知らせを出しても消さない", () => {
    showError("保存できませんでした");
    showToast("このリストは終了しました");
    expect(currentError.value?.title).toBe("保存できませんでした");
  });

  it("モーダルで出した失敗はその中に出し、アプリがモーダルを閉じたら下の層へ移す", async () => {
    const page = mount(ErrorNotice, { props: { layer: 0 } });
    const layer = enterToastLayer();
    const sheet = mount(ErrorNotice, { props: { layer } });
    showError("保存できませんでした");
    await nextTick();
    expect(sheet.text()).toContain("保存できませんでした");
    expect(page.text()).toBe("");

    leaveToastLayer();
    await nextTick();
    expect(page.text()).toContain("保存できませんでした");
    page.unmount();
    sheet.unmount();
  });
});

describe("シートとダイアログの中の失敗", () => {
  function sheetHost() {
    const page = mount(ErrorNotice, {
      props: { layer: 0 },
      attachTo: document.body,
    });
    const sheet = mount(BottomSheet, {
      props: {
        open: true,
        title: "購入先を変更",
        "onUpdate:open": (open: boolean) => sheet.setProps({ open }),
      },
      attachTo: document.body,
    });
    return { page, sheet };
  }

  it("利用者がシートを閉じたら消す", async () => {
    const { page, sheet } = sheetHost();
    await nextTick();
    showError("購入先を変更できませんでした");
    await nextTick();
    expect(sheet.text()).toContain("購入先を変更できませんでした");

    await sheet.get('button[aria-label="閉じる"]').trigger("click");
    await nextTick();
    expect(currentError.value).toBeNull();
    page.unmount();
    sheet.unmount();
  });

  it("アプリがシートを閉じたら、画面に移して残す", async () => {
    const { page, sheet } = sheetHost();
    await nextTick();
    showError("購入先を変更できませんでした");
    await nextTick();

    await sheet.setProps({ open: false });
    await flushPromises();
    expect(sheet.find("dialog[open]").exists()).toBe(false);
    expect(page.text()).toContain("購入先を変更できませんでした");
    page.unmount();
    sheet.unmount();
  });

  it("確定した直後に速く失敗しても、後から届く close で焦点を通知から離さない", async () => {
    // ブラウザでは close イベントは後から届く。
    const close = vi
      .spyOn(HTMLDialogElement.prototype, "close")
      .mockImplementation(function (this: HTMLDialogElement) {
        this.removeAttribute("open");
        setTimeout(() => this.dispatchEvent(new Event("close")));
      });
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const page = mount(ErrorNotice, {
      props: { layer: 0 },
      attachTo: document.body,
    });
    const dialog = mount(ConfirmDialog, {
      props: {
        open: true,
        title: "削除しますか",
        confirmLabel: "削除する",
        "onUpdate:open": (open: boolean) => dialog.setProps({ open }),
        onConfirm: () => {
          showError("リストを削除できませんでした");
        },
      },
      attachTo: document.body,
    });
    await nextTick();
    await dialog
      .findAll("button")
      .find((b) => b.text() === "削除する")
      ?.trigger("click");
    await nextTick();
    vi.runAllTimers();
    await nextTick();

    expect(focusedText()).toContain("リストを削除できませんでした");
    close.mockRestore();
    page.unmount();
    dialog.unmount();
  });
});
