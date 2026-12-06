import type { ItemId, ListItem } from "../domain/item";
import type { ActiveList, ClosedList, ListId, ListName } from "../domain/list";
import type { OpId } from "../domain/op-id";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";
import type { Result } from "@/shared/utils/result";

/** 削除中のリストは、ないものとして扱う（ADR 0011）。 */
export type OpenedList =
  | {
      readonly type: "found";
      readonly list: ActiveList | ClosedList;
      readonly closedAt: Date | null;
    }
  | { readonly type: "missing" };

/** 削除中（deleting）のリストは含めない（ADR 0011）。 */
export type ListEntry = (ActiveList | ClosedList) & { readonly id: ListId };

export type CreateListError = { readonly code: "store-not-found" };

export type ChangeListStoreError =
  { readonly code: "list-not-active" } | { readonly code: "store-not-found" };

export interface ShoppingListRepository {
  /** グループのリストを、新しく作った順で購読する。 */
  observeAll(
    groupId: GroupId,
    observer: Observer<readonly ListEntry[]>,
  ): Unsubscribe;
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
  /** 同じ書き込みで購入先の版を進める（ADR 0013）。オンラインでだけ成立する。 */
  create(
    groupId: GroupId,
    list: { readonly name: ListName; readonly storeId: StoreId },
  ): Promise<Result<ListId, CreateListError>>;
  /** 利用中のリストだけを変える。商品は変えない（FR-017）。 */
  changeStore(
    groupId: GroupId,
    listId: ListId,
    storeId: StoreId,
  ): Promise<Result<void, ChangeListStoreError>>;
}
