import type {
  AddOutcome,
  AddToListError,
  ShoppingListRepository,
  UndoError,
} from "./shopping-list-repository";
import type { ListTarget } from "./toggle-purchased";
import {
  type AddItemError,
  type ItemValues,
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

/** 確定した追加。取り消しは、押した時の画面ではなく、追加を送ったリスト・商品・操作 ID に対して行う。 */
export interface AddedToList {
  readonly target: ListTarget;
  readonly outcome: AddOutcome;
  readonly opId: OpId;
}

/**
 * 入力欄・定番の候補から商品を追加する。同じ商品があれば合算する（FR-015・018〜021）。
 * 入力はここで確かめ、合算するかと合算後の上限は、トランザクションで読んだサーバーの商品で決める。
 */
export async function addToList(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  input: ItemValues,
  memberUids: readonly UserUid[],
  unique: string = crypto.randomUUID(),
): Promise<Result<AddedToList, AddItemError | AddToListError>> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  const item = parseNewItem(input, memberUids);
  if (!item.ok) return item;
  const opId = newOpId(target.viewerUid, unique);
  const outcome = await lists.addOrMerge(
    target.groupId,
    target.listId,
    item.value,
    opId,
  );
  return outcome.ok ? ok({ target, outcome: outcome.value, opId }) : outcome;
}

/** 自分の直前の追加・合算を取り消す。相手が後から変えていれば取り消さない（ui.md S-12、ADR 0014）。 */
export function undoAddToList(
  lists: ShoppingListRepository,
  added: AddedToList,
  unique: string = crypto.randomUUID(),
): Promise<Result<void, UndoError>> {
  const { target, outcome, opId } = added;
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
