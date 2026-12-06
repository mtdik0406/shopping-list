import type { StoreId } from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

/** iconKey が null の購入先は「お店」のアイコンで表す（FR-011）。 */
export interface StoreSummary {
  readonly name: string;
  readonly iconKey: string | null;
}

export interface StoreReader {
  /** 購入先がなければ null（FR-036 の異常データ）。 */
  observeStore(
    groupId: GroupId,
    storeId: StoreId,
    observer: Observer<StoreSummary | null>,
  ): Unsubscribe;
}
