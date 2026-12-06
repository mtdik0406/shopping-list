import { mount } from "@vue/test-utils";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { nextTick } from "vue";
import AppToast from "@/shared/components/AppToast.vue";
import {
  enterToastLayer,
  leaveToastLayer,
  showToast,
} from "@/shared/components/toast";
import { loadTokens } from "./load-tokens";

beforeAll(loadTokens);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AppToast", () => {
  it("--dur-toast の間だけ出す", async () => {
    const wrapper = mount(AppToast, { props: { layer: 0 } });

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
    const wrapper = mount(AppToast, { props: { layer: 0 } });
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

  it.each(["3.2s", "3.2S", "3.2e3ms", ".32e1s"])(
    "ビルドで縮めた表示時間 %s も 3200ms として読む",
    async (value) => {
      const root = document.documentElement.style;
      root.setProperty("--dur-toast", value);
      const wrapper = mount(AppToast, { props: { layer: 0 } });
      try {
        showToast("保存しました");
        await nextTick();
        vi.advanceTimersByTime(3199);
        await nextTick();
        expect(wrapper.text()).toBe("保存しました");

        vi.advanceTimersByTime(1);
        await nextTick();
        expect(wrapper.text()).toBe("");
      } finally {
        wrapper.unmount();
        root.removeProperty("--dur-toast");
      }
    },
  );

  it("次のトーストを出すと、表示時間を数え直す", async () => {
    const wrapper = mount(AppToast, { props: { layer: 0 } });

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

  it("モーダルが開いている間は、最前面のモーダルの中にだけ出す", async () => {
    const page = mount(AppToast, { props: { layer: 0 } });
    const layer = enterToastLayer();
    const modal = mount(AppToast, { props: { layer } });

    showToast("オフラインのため使えません");
    await nextTick();

    expect(page.find('[role="status"]').exists()).toBe(false);
    expect(modal.get('[role="status"]').text()).toBe(
      "オフラインのため使えません",
    );

    leaveToastLayer();
    await nextTick();

    expect(page.get('[role="status"]').text()).toBe(
      "オフラインのため使えません",
    );
    page.unmount();
    modal.unmount();
  });
});
