import type {
  ItemEdit,
  ItemId,
  ItemIdentity,
  ItemState,
  ListItem,
  TotalExceedsMax,
  ValidNewItem,
} from "../domain/item";
import type { ActiveList, ClosedList, ListId, ListName } from "../domain/list";
import type { OpId } from "../domain/op-id";
import type { Quantity } from "../domain/quantity";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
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

export type ListNotActive = { readonly code: "list-not-active" };

/** サーバーで確定した追加・合算。already-applied は、同じ操作 ID の操作が確定済みだったこと（ADR 0014）。 */
export type AddOutcome =
  | { readonly type: "added"; readonly itemId: ItemId; readonly name: string }
  | {
      readonly type: "merged";
      readonly itemId: ItemId;
      readonly name: string;
      readonly quantity: Quantity;
      readonly assigneeUid: UserUid;
      readonly previous: ItemState;
    }
  | { readonly type: "already-applied" };

export type AddToListError = ListNotActive | TotalExceedsMax;

/** 取り消す追加・合算。合算なら、合算の前の値に戻す。 */
interface UndoTarget {
  readonly itemId: ItemId;
  readonly addOpId: OpId;
  readonly previous: ItemState | null;
}

/** 取り消しの前に、商品が消えた・相手が変えた・自分が後から変えた。 */
export type UndoError =
  | ListNotActive
  | { readonly code: "item-not-found" }
  | { readonly code: "changed-by-other" }
  | { readonly code: "changed-by-self" };

/** 画面で選んだ後に、同じ ID の商品が削除・追加し直された。 */
export type ItemReplaced = { readonly code: "item-replaced" };

export type EditItemError =
  | ListNotActive
  | ItemReplaced
  | { readonly code: "item-not-found" }
  | { readonly code: "item-duplicate"; readonly name: string };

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
  /**
   * 追加・合算（FR-018〜021）。サーバーの商品を読んで決め、同じ書き込みで操作 ID を記録する（ADR 0012・0014）。
   * オンラインでだけ成立する。
   */
  addOrMerge(
    groupId: GroupId,
    listId: ListId,
    item: ValidNewItem,
    opId: OpId,
  ): Promise<Result<AddOutcome, AddToListError>>;
  /** 商品の最後の操作が取り消す追加・合算のときだけ取り消す（ADR 0014）。 */
  undoAddition(
    groupId: GroupId,
    listId: ListId,
    target: UndoTarget,
    opId: OpId,
  ): Promise<Result<void, UndoError>>;
  /**
   * 変えた項目だけを書く。正規化後の名前が変わるときは、移す時点のサーバーの商品に変えた項目を当て、
   * 追加の時刻を引き継いで新しい ID の文書へ移し、移す先があれば拒否する（FR-018、ADR 0012）。
   * 変えた後の商品の ID を返す。
   */
  editItem(
    groupId: GroupId,
    listId: ListId,
    item: ItemIdentity,
    edit: ItemEdit,
    opId: OpId,
  ): Promise<Result<ItemId, EditItemError>>;
  /** 画面で選んだ商品と、読んだ商品が違えば消さない。既に消えていれば成功とする。 */
  deleteItem(
    groupId: GroupId,
    listId: ListId,
    item: ItemIdentity,
  ): Promise<Result<void, ListNotActive | ItemReplaced>>;
  /** 利用中のリストだけを変える。商品は変えない（FR-017）。 */
  changeStore(
    groupId: GroupId,
    listId: ListId,
    storeId: StoreId,
  ): Promise<Result<void, ChangeListStoreError>>;
}
