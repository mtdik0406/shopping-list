import {
  type ItemId,
  type ListItem,
  type NewItem,
  parseNewItem,
  type ValidNewItem,
} from "./item";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreId } from "@/features/stores/domain/store";
import { toNameKey } from "@/shared/domain/product-name";
import { err, ok, type Result } from "@/shared/utils/result";

interface SourceList {
  readonly storeId: StoreId;
  readonly items: readonly ListItem[];
}

interface CarryOver {
  readonly storeId: StoreId;
  readonly items: readonly ValidNewItem[];
}

export type CarryOverError =
  | { readonly code: "nothing-selected" }
  /** 正規化後に同じ名前になる商品を2件以上選んだ。新しいリストでは1件にしかならないので、写さない（合算しない）。 */
  | { readonly code: "duplicate-item"; readonly name: string }
  /** 名前・数量が今の規則に合わない以前の商品は、写さずに知らせる。 */
  | { readonly code: "invalid-item"; readonly name: string };

/** 引き継ぎの候補（FR-027）。 */
export function carryOverCandidates(items: readonly ListItem[]): ListItem[] {
  return items.filter((item) => !item.purchased);
}

/** 選んだ未購入の商品を、同じ購入先の新しいリストへ写す内容を作る（FR-027・028）。 */
export function carryOver(
  source: SourceList,
  selectedIds: ReadonlySet<ItemId>,
  memberUids: readonly UserUid[],
  operatorUid: UserUid,
): Result<CarryOver, CarryOverError> {
  const items = carryOverCandidates(source.items)
    .filter((item) => selectedIds.has(item.id))
    .map(({ name, quantity, assigneeUid }): NewItem => ({
      name,
      quantity,
      // 履歴には以前のメンバーの担当が残るが、新しい商品の担当は所属メンバーに限る（FR-022・FR-027）。
      assigneeUid: memberUids.includes(assigneeUid) ? assigneeUid : operatorUid,
      purchased: false,
    }));
  if (items.length === 0) return err({ code: "nothing-selected" });
  const keys = new Set<string>();
  for (const item of items) {
    const key = toNameKey(item.name);
    if (keys.has(key)) return err({ code: "duplicate-item", name: item.name });
    keys.add(key);
  }
  const valid: ValidNewItem[] = [];
  for (const item of items) {
    const parsed = parseNewItem(item, memberUids);
    if (!parsed.ok) return err({ code: "invalid-item", name: item.name });
    valid.push(parsed.value);
  }
  return ok({ storeId: source.storeId, items: valid });
}
