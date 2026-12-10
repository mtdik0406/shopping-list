import { onBeforeUnmount, type Ref, shallowRef, watch } from "vue";

/** 要素の高さ（px）を追う。要素がない間は 0。 */
export function useElementHeight(
  element: Readonly<Ref<HTMLElement | null>>,
): Readonly<Ref<number>> {
  const height = shallowRef(0);
  const observer = new ResizeObserver(([entry]) => {
    height.value = entry?.borderBoxSize[0]?.blockSize ?? 0;
  });
  watch(
    element,
    (el, previous) => {
      if (previous) observer.unobserve(previous);
      if (el) observer.observe(el);
      else height.value = 0;
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    observer.disconnect();
  });
  return height;
}
