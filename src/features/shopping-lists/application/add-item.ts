import type {
  AddOutcome,
  AddToListError,
  ShoppingListRepository,
  UndoError,
} from "./shopping-list-repository";
import type { ListTarget } from "./toggle-purchased";
import {
  addItem,
  type AddItemError,
  type ItemValues,
  type ListItem,
  parseNewItem,
} from "../domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
} from "../domain/list";
import { newOpId, type OpId } from "../domain/op-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

export interface AddedToList {
  readonly outcome: AddOutcome;
  readonly opId: OpId;
}

/**
 * 入力欄・定番の候補から商品を追加する。同じ商品があれば合算する（FR-015・018〜021）。
 * 画面の商品で先に確かめ、合算するかと上限はサーバーの商品で決め直す。
 */
export async function addToList(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  items: readonly ListItem[],
  input: ItemValues,
  memberUids: readonly UserUid[],
  unique: string = crypto.randomUUID(),
): Promise<Result<AddedToList, AddItemError | AddToListError>> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  const item = parseNewItem(input, memberUids);
  if (!item.ok) return item;
  const checked = addItem(items, item.value, memberUids);
  if (!checked.ok) return checked;
  const opId = newOpId(target.viewerUid, unique);
  const outcome = await lists.addOrMerge(
    target.groupId,
    target.listId,
    item.value,
    opId,
  );
  return outcome.ok ? ok({ outcome: outcome.value, opId }) : outcome;
}

/** 自分の直前の追加・合算を取り消す。相手が後から変えていれば取り消さない（ui.md S-12、ADR 0014）。 */
export function undoAddToList(
  lists: ShoppingListRepository,
  target: ListTarget,
  added: AddedToList,
  unique: string = crypto.randomUUID(),
): Promise<Result<void, UndoError>> {
  const { outcome, opId } = added;
  if (outcome.type === "already-applied")
    return Promise.resolve(err({ code: "changed-by-other" }));
  return lists.undoAddition(
    target.groupId,
    target.listId,
    {
      itemId: outcome.itemId,
      addOpId: opId,
      previous: outcome.type === "merged" ? outcome.previous : null,
    },
    newOpId(target.viewerUid, unique),
  );
}
