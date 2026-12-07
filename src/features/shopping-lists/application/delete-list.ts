import type {
  OfflineError,
  ShoppingListRepository,
} from "./shopping-list-repository";
import type { ListId } from "../domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { Result } from "@/shared/utils/result";

/** 利用中・終了済みのリストを削除する。元に戻せない（FR-026・037）。 */
export function deleteList(
  lists: ShoppingListRepository,
  groupId: GroupId,
  listId: ListId,
): Promise<Result<void, OfflineError>> {
  return lists.delete(groupId, listId);
}

/** 途中で止まった削除を続ける（ADR 0011）。 */
export function finishPendingDeletions(
  lists: ShoppingListRepository,
  groupId: GroupId,
): Promise<void> {
  return lists.finishPendingDeletions(groupId);
}
