import type { ItemId, ListItem, NewItem } from "./item";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreId } from "@/features/stores/domain/store";

interface SourceList {
  readonly storeId: StoreId;
  readonly items: readonly ListItem[];
}

interface CarryOver {
  readonly storeId: StoreId;
  readonly items: readonly NewItem[];
}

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
): CarryOver {
  const items = carryOverCandidates(source.items)
    .filter((item) => selectedIds.has(item.id))
    .map(({ name, quantity, assigneeUid }): NewItem => ({
      name,
      quantity,
      // 履歴には以前のメンバーの担当が残るが、新しい商品の担当は所属メンバーに限る（FR-022・FR-027）。
      assigneeUid: memberUids.includes(assigneeUid) ? assigneeUid : operatorUid,
      purchased: false,
    }));
  return { storeId: source.storeId, items };
}
