import type {
  ChangeListStoreError,
  ShoppingListRepository,
} from "./shopping-list-repository";
import type { ListId } from "../domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import type { Result } from "@/shared/utils/result";

/** 利用中のリストの購入先を変える。商品と変更先の一致は求めない（FR-017）。 */
export function changeListStore(
  lists: ShoppingListRepository,
  groupId: GroupId,
  listId: ListId,
  storeId: StoreId,
): Promise<Result<void, ChangeListStoreError>> {
  return lists.changeStore(groupId, listId, storeId);
}
