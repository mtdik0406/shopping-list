import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";
import {
  clearError,
  currentError,
  showError,
} from "@/shared/components/error-notice";
import {
  currentToast,
  dismissToast,
  enterToastLayer,
  leaveToastLayer,
  showToast,
} from "@/shared/components/toast";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  const toast = currentToast.value;
  if (toast) dismissToast(toast.id);
  clearError();
  vi.useRealTimers();
});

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

    const banner = wrapper.get(".error-banner");
    expect(banner.text()).toContain("保存できませんでした");
    expect(banner.text()).toContain("オフラインのため使えません");
    expect(banner.attributes("role")).toBeUndefined();
    expect(banner.attributes("aria-live")).toBeUndefined();
    expect(document.activeElement).toBe(banner.element);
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
    expect(document.activeElement).toBe(wrapper.get(".error-banner").element);
    wrapper.unmount();
  });

  it("次の知らせを出したら消す", () => {
    showError("保存できませんでした");
    showToast("保存しました");
    expect(currentError.value).toBeNull();
  });

  it("モーダルで出した失敗は、そのモーダルの中に出し、閉じたら消す", async () => {
    const page = mount(ErrorNotice, { props: { layer: 0 } });
    const layer = enterToastLayer();
    const sheet = mount(ErrorNotice, { props: { layer } });
    showError("保存できませんでした");
    await nextTick();
    expect(sheet.find(".error-banner").exists()).toBe(true);
    expect(page.find(".error-banner").exists()).toBe(false);

    leaveToastLayer();
    expect(currentError.value).toBeNull();
    page.unmount();
    sheet.unmount();
  });

  it("画面で出した失敗は、モーダルを開いて閉じても残す", () => {
    showError("読み込めませんでした");
    enterToastLayer();
    leaveToastLayer();
    expect(currentError.value?.title).toBe("読み込めませんでした");
  });
});
