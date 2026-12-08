import type { ListItem } from "./item";
import type { StoreId } from "@/features/stores/domain/store";
import { toNameKey } from "@/shared/domain/product-name";

/** 候補に出す定番。定番の持ち主は staples なので、必要な値だけを受ける。 */
export interface StapleChoice {
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: number;
}

/** リストの購入先の定番（FR-015）。 */
export function staplesOfStore<T extends StapleChoice>(
  staples: readonly T[],
  storeId: StoreId,
): T[] {
  return staples.filter((staple) => staple.storeId === storeId);
}

/**
 * 入力欄の候補は、リストの購入先の定番のうち、リストにないもの（FR-015、ui.md S-12）。
 * 追加を送った商品は、リストに届く前から外す。届いた時に外すと、次の候補を押している間に候補が詰まり、押した指の下から逃げる。
 * 入力した文字を、正規化後の名前に含むものに絞る。
 */
export function quickAddCandidates<T extends StapleChoice>(
  staples: readonly T[],
  storeId: StoreId,
  items: readonly ListItem[],
  typed: string,
  sentKeys: ReadonlySet<string> = new Set(),
): T[] {
  const listed = listedKeys(items);
  const query = toNameKey(typed);
  return staplesOfStore(staples, storeId).filter((staple) => {
    const key = toNameKey(staple.name);
    return !listed.has(key) && !sentKeys.has(key) && key.includes(query);
  });
}

/** 追加を送った名前のうち、リストに届いたもの。候補から外し続けなくてよい。 */
export function arrivedKeys(
  sentKeys: Iterable<string>,
  items: readonly ListItem[],
): string[] {
  const listed = listedKeys(items);
  return [...sentKeys].filter((key) => listed.has(key));
}

function listedKeys(items: readonly ListItem[]): Set<string> {
  return new Set(items.map((item) => toNameKey(item.name)));
}

/** 入力した名前が購入先の定番なら、そのいつもの数量（ui.md S-12）。定番でなければ null。 */
export function usualQuantityOf(
  staples: readonly StapleChoice[],
  storeId: StoreId,
  name: string,
): number | null {
  const key = toNameKey(name.trim());
  return (
    staplesOfStore(staples, storeId).find((s) => toNameKey(s.name) === key)
      ?.usualQty ?? null
  );
}
