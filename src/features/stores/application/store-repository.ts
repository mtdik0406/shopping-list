import type { StoreId, StoreName, StoreOption } from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";
import type { Result } from "@/shared/utils/result";

interface StoreFields {
  readonly name: StoreName;
  readonly iconKey: string | null;
}

export type StoreDuplicate = { readonly code: "store-duplicate" };

export type UpdateStoreError =
  StoreDuplicate | { readonly code: "store-not-found" };

export type DeleteStoreError = { readonly code: "store-in-use" };

/** 書き込みはトランザクションで、オンラインでだけ成立する。 */
export interface StoreRepository {
  /** グループの購入先を名前の順で購読する。 */
  observeAll(
    groupId: GroupId,
    observer: Observer<readonly StoreOption[]>,
  ): Unsubscribe;
  /** リスト（状態を問わない）と定番が参照する購入先の ID を購読する。 */
  observeReferencedIds(
    groupId: GroupId,
    observer: Observer<ReadonlySet<StoreId>>,
  ): Unsubscribe;
  /** 名前の索引と同じ書き込みで作る（ADR 0013）。 */
  create(
    groupId: GroupId,
    store: StoreFields,
  ): Promise<Result<StoreId, StoreDuplicate>>;
  update(
    groupId: GroupId,
    storeId: StoreId,
    store: StoreFields,
  ): Promise<Result<void, UpdateStoreError>>;
  /** 参照があれば消さない（FR-012、ADR 0013）。既に消えていれば成功とする。 */
  delete(
    groupId: GroupId,
    storeId: StoreId,
  ): Promise<Result<void, DeleteStoreError>>;
}
