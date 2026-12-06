import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import AppToast from "@/shared/components/AppToast.vue";
import { showToast } from "@/shared/components/toast";

beforeEach(() => {
  vi.useFakeTimers();
  const root = document.documentElement.style;
  root.setProperty("--dur-toast", "3200ms");
  root.setProperty("--dur-toast-undo", "6000ms");
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("style");
});

describe("AppToast", () => {
  it("--dur-toast の間だけ出す", async () => {
    const wrapper = mount(AppToast);

    showToast("保存しました");
    await nextTick();
    expect(wrapper.get('[role="status"]').text()).toBe("保存しました");

    vi.advanceTimersByTime(3199);
    await nextTick();
    expect(wrapper.text()).toBe("保存しました");

    vi.advanceTimersByTime(1);
    await nextTick();
    expect(wrapper.text()).toBe("");
    wrapper.unmount();
  });

  it("取り消し付きは --dur-toast-undo の間出し、押すと取り消して消す", async () => {
    const wrapper = mount(AppToast);
    const undo = vi.fn();

    showToast("納豆 を追加", { label: "取り消す", run: undo });
    await nextTick();
    vi.advanceTimersByTime(5999);
    await nextTick();
    await wrapper.get("button").trigger("click");

    expect(undo).toHaveBeenCalledOnce();
    expect(wrapper.text()).toBe("");
    wrapper.unmount();
  });

  it("次のトーストを出すと、表示時間を数え直す", async () => {
    const wrapper = mount(AppToast);

    showToast("1つ目");
    await nextTick();
    vi.advanceTimersByTime(3000);
    showToast("2つ目");
    await nextTick();
    vi.advanceTimersByTime(3000);
    await nextTick();

    expect(wrapper.text()).toBe("2つ目");
    wrapper.unmount();
  });
});
