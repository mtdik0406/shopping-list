import type { ItemId, ListItem } from "../domain/item";
import type { ActiveList, ClosedList, ListId } from "../domain/list";
import type { OpId } from "../domain/op-id";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

/** 削除中のリストは、ないものとして扱う（ADR 0011）。 */
export type OpenedList =
  | {
      readonly type: "found";
      readonly list: ActiveList | ClosedList;
      readonly closedAt: Date | null;
    }
  | { readonly type: "missing" };

export interface ShoppingListRepository {
  observeList(
    groupId: GroupId,
    listId: ListId,
    observer: Observer<OpenedList>,
  ): Unsubscribe;
  observeItems(
    groupId: GroupId,
    listId: ListId,
    observer: Observer<readonly ListItem[]>,
  ): Unsubscribe;
  /**
   * リストを読まずに、同じ書き込みでリストの版を進める（ADR 0011・0016）。
   * サーバーが確定すると終わり、拒否されると失敗する。オフラインの間は終わらない。
   */
  setPurchased(
    groupId: GroupId,
    listId: ListId,
    itemId: ItemId,
    purchased: boolean,
    opId: OpId,
  ): Promise<void>;
}
