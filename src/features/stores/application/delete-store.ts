import type { DeleteStoreError, StoreRepository } from "./store-repository";
import type { StoreId } from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Result } from "@/shared/utils/result";

/** 参照されていない購入先を削除する。表示の「使用中」ではなく、削除するときの参照で決める（FR-012）。 */
export function deleteStore(
  repository: StoreRepository,
  groupId: GroupId,
  storeId: StoreId,
): Promise<Result<void, DeleteStoreError>> {
  return repository.delete(groupId, storeId);
}
