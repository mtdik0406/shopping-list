import type {
  CloseListError,
  ShoppingListRepository,
} from "./shopping-list-repository";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  type ListId,
} from "../domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import { err, type Result } from "@/shared/utils/result";

/**
 * 買い物を終える（FR-025・033）。相手の端末の未送信は確かめずに終える。
 * 空のリストも終えられる。
 */
export function closeList(
  lists: ShoppingListRepository,
  groupId: GroupId,
  listId: ListId,
  list: ActiveList | ClosedList,
): Promise<Result<void, CloseListError>> {
  if (!acceptsChanges(list))
    return Promise.resolve(err({ code: "list-not-active" }));
  return lists.close(groupId, listId);
}
