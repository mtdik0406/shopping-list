import type { ListItem } from "./item";
import type { StoreId } from "@/features/stores/domain/store";
import { toNameKey } from "@/shared/domain/product-name";

/** 候補に出す定番。定番の持ち主は staples なので、必要な値だけを受ける。 */
export interface StapleChoice {
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: number;
}

/**
 * 入力欄の候補は、リストの購入先の定番のうち、リストにないもの（FR-015、ui.md S-12）。
 * 入力した文字を、正規化後の名前に含むものに絞る。
 */
export function quickAddCandidates<T extends StapleChoice>(
  staples: readonly T[],
  storeId: StoreId,
  items: readonly ListItem[],
  typed: string,
): T[] {
  const listed = new Set(items.map((item) => toNameKey(item.name)));
  const query = toNameKey(typed);
  return staples.filter((staple) => {
    if (staple.storeId !== storeId) return false;
    const key = toNameKey(staple.name);
    return !listed.has(key) && key.includes(query);
  });
}

/** 入力した名前が購入先の定番なら、そのいつもの数量（ui.md S-12）。定番でなければ null。 */
export function usualQuantityOf(
  staples: readonly StapleChoice[],
  storeId: StoreId,
  name: string,
): number | null {
  const key = toNameKey(name.trim());
  return (
    staples.find((s) => s.storeId === storeId && toNameKey(s.name) === key)
      ?.usualQty ?? null
  );
}
