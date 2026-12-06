import type {
  EditItemError,
  ListNotActive,
  ShoppingListRepository,
} from "./shopping-list-repository";
import type { ListTarget } from "./toggle-purchased";
import {
  checkItemEdit,
  type ItemChanges,
  type ItemEditError,
  type ItemId,
  type ListItem,
} from "../domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
} from "../domain/list";
import { newOpId } from "../domain/op-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

/**
 * 利用中のリストの商品の名前・数量・担当のうち、変えた項目だけを書く。相手がその間に変えたほかの項目は残す。
 * 名前の重複は合算せずに拒否する（FR-018）。
 */
export async function editListItem(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  items: readonly ListItem[],
  item: ListItem,
  changes: ItemChanges,
  memberUids: readonly UserUid[],
  unique: string = crypto.randomUUID(),
): Promise<Result<ItemId, ItemEditError | EditItemError>> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  const edit = checkItemEdit(items, item, changes, memberUids);
  if (!edit.ok) return edit;
  if (Object.keys(edit.value).length === 0) return ok(item.id);
  return lists.editItem(
    target.groupId,
    target.listId,
    item.id,
    edit.value,
    newOpId(target.viewerUid, unique),
  );
}

/** 利用中のリストの商品を削除する。確認は画面で行う（FR-018）。 */
export async function deleteListItem(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  item: ListItem,
): Promise<Result<void, ListNotActive>> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  return lists.deleteItem(target.groupId, target.listId, item.id);
}
