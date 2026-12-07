import type { StapleFields, StapleId } from "../domain/staple";
import type { UsualQuantity } from "../domain/usual-quantity";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { ProductName } from "@/shared/domain/product-name";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";
import type { Result } from "@/shared/utils/result";

export interface StapleEntry {
  readonly id: StapleId;
  readonly storeId: StoreId;
  readonly name: ProductName;
  readonly usualQty: UsualQuantity;
}

/** 同じ購入先に正規化後の名前が同じ定番があった。name はその定番の名前。 */
type StapleConflict = {
  readonly code: "staple-duplicate";
  readonly name: ProductName;
};

export type Offline = { readonly code: "offline" };

export type SaveStapleError =
  StapleConflict | { readonly code: "store-not-found" } | Offline;

export type UpdateStapleError =
  SaveStapleError | { readonly code: "staple-not-found" };

/**
 * 書き込みはトランザクションで、オンラインでだけ成立する。
 * 同じ購入先で正規化後の名前が同じ定番を2件にしないことは、Rules が文書 ID で、
 * 移す先の上書きの拒否はトランザクションで守る（ADR 0012・0017）。
 */
export interface StapleRepository {
  /** 購入先1つの定番を名前の順で購読する（FR-015）。 */
  observeByStore(
    groupId: GroupId,
    storeId: StoreId,
    observer: Observer<readonly StapleEntry[]>,
  ): Unsubscribe;
  /** グループの定番を名前の順で購読する（S-20）。 */
  observeAll(
    groupId: GroupId,
    observer: Observer<readonly StapleEntry[]>,
  ): Unsubscribe;
  /** 購入先の版を同じ書き込みで進める（ADR 0013）。 */
  create(
    groupId: GroupId,
    staple: StapleFields,
  ): Promise<Result<StapleId, SaveStapleError>>;
  /** 正規化後の名前か購入先が変わるときは、新しい ID の文書へ移す（ADR 0012）。戻り値は変更後の ID。 */
  update(
    groupId: GroupId,
    stapleId: StapleId,
    staple: StapleFields,
  ): Promise<Result<StapleId, UpdateStapleError>>;
  /** 既に消えていれば成功とする。 */
  delete(groupId: GroupId, stapleId: StapleId): Promise<Result<void, Offline>>;
}
