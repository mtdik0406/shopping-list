import type { ItemId, ListItem } from "../domain/item";
import type { ActiveList, ClosedList, ListId, ListName } from "../domain/list";
import type { OpId } from "../domain/op-id";
import type { ListServerState } from "../domain/unreflected";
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
export type ListEntry =
  | (ActiveList & { readonly id: ListId; readonly closedAt: null })
  | (ClosedList & { readonly id: ListId; readonly closedAt: Date });

export type CreateListError = { readonly code: "store-not-found" };

export type ChangeListStoreError =
  { readonly code: "list-not-active" } | { readonly code: "store-not-found" };

/** オフラインでは成立しない操作が、接続がなくて失敗した（ADR 0016）。 */
export type OfflineError = { readonly code: "offline" };

export type CloseListError =
  | { readonly code: "list-not-active" }
  | { readonly code: "store-not-found" }
  | OfflineError;

/** サーバーが拒否した（終了・削除の後の書き込み、消された商品など）。 */
export type SetPurchasedError = { readonly code: "rejected" };

/** no-access：リストを読めない（所属がない）。 */
export type ListAccess = ListServerState | "no-access";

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
   * サーバーが確定すると終わる。オフラインの間は終わらない。
   */
  setPurchased(
    groupId: GroupId,
    listId: ListId,
    itemId: ItemId,
    purchased: boolean,
    opId: OpId,
  ): Promise<Result<void, SetPurchasedError>>;
  /** 端末のキャッシュではなく、サーバーの今の状態を読む。 */
  readServerState(groupId: GroupId, listId: ListId): Promise<ListAccess>;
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
  /**
   * 終了時の購入先名を固定する（FR-025・026、ADR 0011）。オンラインでだけ成立する。
   * この端末の送信待ちの書き込みを送り終えてから終える。
   */
  close(
    groupId: GroupId,
    listId: ListId,
  ): Promise<Result<void, CloseListError>>;
  /**
   * 削除中にしてから商品・操作 ID・リストを消す（FR-026・037、ADR 0011）。
   * 削除中にするのはオンラインでだけ成立し、成立したら消し終えるのを待たずに終わる。
   * 消し終える前に止まると削除中のまま残り、finishPendingDeletions が続ける。
   */
  delete(groupId: GroupId, listId: ListId): Promise<Result<void, OfflineError>>;
  /** 途中で止まった削除を続ける（ADR 0011）。 */
  finishPendingDeletions(groupId: GroupId): Promise<void>;
}
