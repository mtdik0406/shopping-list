import type { StapleId } from "../domain/staple";
import type { UsualQuantity } from "../domain/usual-quantity";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { ProductName } from "@/shared/domain/product-name";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

export interface StapleEntry {
  readonly id: StapleId;
  readonly storeId: StoreId;
  readonly name: ProductName;
  readonly usualQty: UsualQuantity;
}

export interface StapleReader {
  /** 購入先1つの定番を名前の順で購読する（FR-015）。 */
  observeByStore(
    groupId: GroupId,
    storeId: StoreId,
    observer: Observer<readonly StapleEntry[]>,
  ): Unsubscribe;
}
