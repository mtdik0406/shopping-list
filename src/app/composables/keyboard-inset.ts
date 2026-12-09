import { onBeforeUnmount, onMounted, type Ref, shallowRef } from "vue";

export interface KeyboardInset {
  /** 画面の上端（レイアウトビューポートの上端）から、見えている範囲の上端までの距離。 */
  readonly offsetTop: number;
  /** 見えている範囲が画面より低いときの、その高さ。低くないとき・指で拡大しているとき・visualViewport がないときは undefined。 */
  readonly visibleHeight: number | undefined;
}

const NONE: KeyboardInset = { offsetTop: 0, visibleHeight: undefined };

/**
 * キーボードで見えている範囲（visualViewport）が画面より狭いとき、その位置と高さを返す。
 * iOS の Safari は、キーボードを出してもレイアウトビューポートを縮めず、入力欄を見せるために見えている範囲を下へ動かす。
 * レイアウトビューポートの高さは、position: fixed で画面いっぱいに置いた要素（layoutViewport）で測る。
 */
export function useKeyboardInset(
  layoutViewport: Readonly<Ref<HTMLElement | null>>,
): Readonly<Ref<KeyboardInset>> {
  const state = shallowRef<KeyboardInset>(NONE);
  const viewport = window.visualViewport;

  function update() {
    const layout = layoutViewport.value;
    // 指で拡大している間は、見えている範囲が狭いのはキーボードのためとは限らないので、追わない。
    if (!viewport || !layout || Math.abs(viewport.scale - 1) > 0.01) {
      state.value = NONE;
      return;
    }
    const layoutHeight = layout.getBoundingClientRect().height;
    const visibleHeight = Math.round(viewport.height);
    state.value =
      visibleHeight < Math.round(layoutHeight)
        ? { offsetTop: Math.round(viewport.offsetTop), visibleHeight }
        : NONE;
  }

  onMounted(() => {
    if (!viewport) return;
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
  });
  onBeforeUnmount(() => {
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
  });

  return state;
}
