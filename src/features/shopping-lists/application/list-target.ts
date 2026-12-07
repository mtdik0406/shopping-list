import type { ListId } from "../domain/list";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";

/** 書き込むリストと、操作 ID に使う操作者。 */
export interface ListTarget {
  readonly groupId: GroupId;
  readonly listId: ListId;
  readonly viewerUid: UserUid;
}
