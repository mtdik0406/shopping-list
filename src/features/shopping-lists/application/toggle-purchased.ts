import type { ShoppingListRepository } from "./shopping-list-repository";
import type { ListItem } from "../domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  type ListId,
} from "../domain/list";
import { newOpId } from "../domain/op-id";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

export interface ListTarget {
  readonly groupId: GroupId;
  readonly listId: ListId;
  readonly viewerUid: UserUid;
}

/**
 * 購入チェックを切り替える。数量は変えない。担当を問わず、だれでも切り替えられる（FR-023・024）。
 * 返る Promise はサーバーが確定するまで終わらないので、画面の表示はその結果を待たない。
 */
export function togglePurchased(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  item: ListItem,
  unique: string = crypto.randomUUID(),
): Result<Promise<void>, { readonly code: "list-not-active" }> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  return ok(
    lists.setPurchased(
      target.groupId,
      target.listId,
      item.id,
      !item.purchased,
      newOpId(target.viewerUid, unique),
    ),
  );
}
