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
import type { ServerView } from "../domain/sync-record";
import type { ListServerState } from "../domain/unreflected";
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
export type ListEntry =
  | (ActiveList & { readonly id: ListId; readonly closedAt: null })
  | (ClosedList & { readonly id: ListId; readonly closedAt: Date });

export type ActiveListEntry = Extract<ListEntry, ActiveList>;
export type ClosedListEntry = Extract<ListEntry, ClosedList>;

export type CreateListError = { readonly code: "store-not-found" };

/** 引き継ぐ元のリストが、削除された・削除中になった（FR-026・037）。 */
export type CarryOverListError =
  CreateListError | { readonly code: "source-missing" };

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

export type AddToListError = ListNotActive | TotalExceedsMax | OfflineError;

/** 取り消す追加・合算。合算なら、合算の前の値に戻す。 */
interface UndoTarget {
  readonly itemId: ItemId;
  readonly addOpId: OpId;
  readonly previous: ItemState | null;
}

/** 取り消しの前に、商品が消えた・相手が変えた・自分が後から変えた。 */
export type UndoError =
  | ListNotActive
  | OfflineError
  | { readonly code: "item-not-found" }
  | { readonly code: "changed-by-other" }
  | { readonly code: "changed-by-self" };

/** 画面で選んだ後に、同じ ID の商品が削除・追加し直された。 */
export type ItemReplaced = { readonly code: "item-replaced" };

export type EditItemError =
  | ListNotActive
  | OfflineError
  | ItemReplaced
  | { readonly code: "item-not-found" }
  | { readonly code: "item-duplicate"; readonly name: string };

/**
 * 購読から分かるサーバーとの通じ方。not-answered：この購読でサーバーがまだ応えていない。
 * reachable：今の結果がサーバーによる。unreachable：応えた後に、キャッシュだけの結果に変わった。
 */
export type ServerState = "not-answered" | "reachable" | "unreachable";

/** 端末のキャッシュの結果も含めた商品。 */
interface CachedItems {
  readonly items: readonly ListItem[];
  readonly server: ServerState;
}

export interface ShoppingListRepository {
  /** グループの利用中のリストを、新しく作った順で購読する。 */
  observeActive(
    groupId: GroupId,
    observer: Observer<readonly ActiveListEntry[]>,
  ): Unsubscribe;
  /** グループの終了済みのリスト（履歴）を、新しく作った順で購読する。 */
  observeClosed(
    groupId: GroupId,
    observer: Observer<readonly ClosedListEntry[]>,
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
  /** キャッシュだけの結果も知らせる。保存済みのリストをオフラインで開くため（FR-030）。 */
  observeCachedItems(
    groupId: GroupId,
    listId: ListId,
    observer: Observer<CachedItems>,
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
  /** 購入チェックの結果を決めるために、商品の最後の操作 ID とリストの状態をサーバーから読む（ADR 0016）。 */
  readCheckResult(
    groupId: GroupId,
    listId: ListId,
    itemId: ItemId,
  ): Promise<ServerView>;
  /** この端末の送信待ちの書き込みが、すべてサーバーに届くと終わる。 */
  waitForPendingWrites(): Promise<void>;
  /** 同じ書き込みで購入先の版を進める（ADR 0013）。オンラインでだけ成立する。 */
  create(
    groupId: GroupId,
    list: { readonly name: ListName; readonly storeId: StoreId },
  ): Promise<Result<ListId, CreateListError>>;
  /** 作る前のリストの ID。押し直しても同じリストに書くため、作る前に決める。 */
  newListId(groupId: GroupId): ListId;
  /**
   * 引き継ぎ（FR-027・028）：元のリストが削除・削除中でなければ、新しいリストと商品を同じ書き込みで作る。
   * 同じ ID のリストが既にあれば、前の試みが確定していたものとして何も書かずに成功とする。
   * 商品はすべて同じ操作 ID を最後の操作にする。操作 ID の記録は作らない（取り消しの対象ではない）。
   * オンラインでだけ成立する。
   */
  createWithItems(
    groupId: GroupId,
    sourceListId: ListId,
    list: {
      readonly id: ListId;
      readonly name: ListName;
      readonly storeId: StoreId;
    },
    items: readonly ValidNewItem[],
    opId: OpId,
  ): Promise<Result<ListId, CarryOverListError>>;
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
  ): Promise<Result<void, ListNotActive | ItemReplaced | OfflineError>>;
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
