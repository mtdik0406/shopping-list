import type { StoreId, StoreOption } from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

export interface StoreReader {
  /** グループの購入先を名前の順で購読する。 */
  observeAll(
    groupId: GroupId,
    observer: Observer<readonly StoreOption[]>,
  ): Unsubscribe;
  /** 購入先がなければ null（FR-036 の異常データ）。 */
  observeStore(
    groupId: GroupId,
    storeId: StoreId,
    observer: Observer<StoreOption | null>,
  ): Unsubscribe;
}
