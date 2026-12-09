import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";
import { useKeyboardInset } from "@/app/composables/keyboard-inset";

const LAYOUT_HEIGHT = 800;

class FakeVisualViewport extends EventTarget {
  height = LAYOUT_HEIGHT;
  offsetTop = 0;
  scale = 1;

  set(values: Partial<Pick<this, "height" | "offsetTop" | "scale">>) {
    Object.assign(this, values);
    this.dispatchEvent(new Event("resize"));
  }

  scrollTo(offsetTop: number) {
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event("scroll"));
  }
}

function setVisualViewport(value: unknown) {
  Object.defineProperty(window, "visualViewport", {
    value,
    configurable: true,
  });
}

const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
afterEach(() => {
  if (original) Object.defineProperty(window, "visualViewport", original);
  else Reflect.deleteProperty(window, "visualViewport");
});

function setUp() {
  const layout = document.createElement("div");
  // jsdom は配置を計算しないので、レイアウトビューポートの高さを与える。
  layout.getBoundingClientRect = () =>
    DOMRect.fromRect({ width: 0, height: LAYOUT_HEIGHT });
  const layoutViewport = ref<HTMLElement | null>(layout);
  let state!: ReturnType<typeof useKeyboardInset>;
  const wrapper = mount(
    defineComponent({
      setup() {
        state = useKeyboardInset(layoutViewport);
        return () => h("div");
      },
    }),
  );
  return { state: () => state.value, wrapper };
}

describe("useKeyboardInset（ui.md 第10章 iPhoneのキーボード）", () => {
  it("キーボードで見えている範囲が縮むと、隠れる高さと見えている高さを返す", () => {
    const viewport = new FakeVisualViewport();
    setVisualViewport(viewport);
    const { state } = setUp();
    expect(state()).toEqual({ inset: 0, visibleHeight: undefined });

    viewport.set({ height: 500 });
    expect(state()).toEqual({ inset: 300, visibleHeight: 500 });
  });

  it("見えている範囲が画面の高さに戻ると、持ち上げをやめる", () => {
    const viewport = new FakeVisualViewport();
    setVisualViewport(viewport);
    const { state } = setUp();
    viewport.set({ height: 500 });

    viewport.set({ height: LAYOUT_HEIGHT });
    expect(state()).toEqual({ inset: 0, visibleHeight: undefined });
  });

  it("見えている範囲が下へずれた分（offsetTop）を、隠れる高さから引く", () => {
    const viewport = new FakeVisualViewport();
    setVisualViewport(viewport);
    const { state } = setUp();

    viewport.set({ height: 500 });
    viewport.scrollTo(120);
    expect(state()).toEqual({ inset: 180, visibleHeight: 500 });

    // 見えている範囲が画面の下端まで動いても、高さは縮んだまま。
    viewport.scrollTo(300);
    expect(state()).toEqual({ inset: 0, visibleHeight: 500 });
  });

  it("指で拡大している間は、持ち上げない", () => {
    const viewport = new FakeVisualViewport();
    setVisualViewport(viewport);
    const { state } = setUp();

    viewport.set({ height: 400, scale: 2 });
    expect(state()).toEqual({ inset: 0, visibleHeight: undefined });
  });

  it("画面を離れた後は、見えている範囲の変化を追わない", () => {
    const viewport = new FakeVisualViewport();
    setVisualViewport(viewport);
    const { state, wrapper } = setUp();

    wrapper.unmount();
    viewport.set({ height: 500 });
    expect(state()).toEqual({ inset: 0, visibleHeight: undefined });
  });

  it("visualViewport がないブラウザでも、例外を出さずにマウントでき、持ち上げない", () => {
    setVisualViewport(undefined);
    const { state } = setUp();

    expect(state()).toEqual({ inset: 0, visibleHeight: undefined });
  });
});
