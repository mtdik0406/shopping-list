import type { StoreOption } from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Observer, Unsubscribe } from "@/shared/utils/observer";

export interface StoreCatalog {
  /** グループの購入先を名前の順で購読する。 */
  observeAll(
    groupId: GroupId,
    observer: Observer<readonly StoreOption[]>,
  ): Unsubscribe;
}
