import { type Ref, readonly, shallowRef, watch } from "vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import { arrivedKeys } from "@/features/shopping-lists/domain/quick-add";
import { toNameKey } from "@/shared/domain/product-name";

/** 追加を送った商品の名前（正規化後）。候補から先に外し、続けて押す候補が押している間に詰まらないようにする。 */
export function useSentAdditions(
  items: Readonly<Ref<readonly ListItem[] | undefined>>,
) {
  const keys = shallowRef<ReadonlySet<string>>(new Set());
  const settled = new Set<string>();

  function forgetKeys(gone: Iterable<string>) {
    const next = new Set(keys.value);
    for (const key of gone) {
      next.delete(key);
      settled.delete(key);
    }
    keys.value = next;
  }

  // 確定した名前は、届いたかを問わず次の一覧で外す。取り消し・相手の削除と一度に届くと、商品を含む一覧が来ない。
  watch(items, (list) => {
    forgetKeys(
      list === undefined
        ? keys.value
        : [...settled, ...arrivedKeys(keys.value, list)],
    );
  });

  async function track<T extends { readonly ok: boolean }>(
    name: string,
    write: Promise<T>,
  ): Promise<T> {
    const key = toNameKey(name);
    keys.value = new Set(keys.value).add(key);
    try {
      const result = await write;
      if (!result.ok) forgetKeys([key]);
      else if (keys.value.has(key)) {
        settled.add(key);
        forgetKeys(arrivedKeys([key], items.value ?? []));
      }
      return result;
    } catch (error) {
      forgetKeys([key]);
      throw error;
    }
  }

  return {
    keys: readonly(keys),
    track,
    forget: (name: string) => {
      forgetKeys([toNameKey(name)]);
    },
  };
}
