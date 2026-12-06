import { ref, watch, type Ref } from "vue";

/** Story の中で書き換える値。Controls で args を変えたら、その値に戻す。 */
export function argRef<T>(read: () => T): Ref<T> {
  const value = ref(read()) as Ref<T>;
  watch(read, (next) => {
    value.value = next;
  });
  return value;
}
