import type { ShoppingListRepository } from "./shopping-list-repository";
import type { ListItem } from "../domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  type ListId,
} from "../domain/list";
import { newOpId } from "../domain/op-id";
import {
  type UnreflectedReason,
  unreflectedReason,
} from "../domain/unreflected";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { err, ok, type Result } from "@/shared/utils/result";

export interface ListTarget {
  readonly groupId: GroupId;
  readonly listId: ListId;
  readonly viewerUid: UserUid;
}

/**
 * confirmed：サーバーで確定した。unreflected：拒否された（ADR 0016）。
 * no-access：拒否の後にリストを読めない。所属がないときは S-35 で伝えるので、理由を決めない。
 */
export type ToggleOutcome =
  | { readonly type: "confirmed" }
  | { readonly type: "unreflected"; readonly reason: UnreflectedReason }
  | { readonly type: "no-access" };

/**
 * 購入チェックを切り替える。数量は変えない。担当を問わず、だれでも切り替えられる（FR-023・024）。
 * 返る Promise はサーバーが確定するまで終わらないので、画面の表示はその結果を待たない。
 */
export function togglePurchased(
  lists: ShoppingListRepository,
  target: ListTarget,
  list: ActiveList | ClosedList,
  item: ListItem,
  unique: string = crypto.randomUUID(),
): Result<Promise<ToggleOutcome>, { readonly code: "list-not-active" }> {
  if (!acceptsChanges(list)) return err({ code: "list-not-active" });
  return ok(
    (async (): Promise<ToggleOutcome> => {
      const written = await lists.setPurchased(
        target.groupId,
        target.listId,
        item.id,
        !item.purchased,
        newOpId(target.viewerUid, unique),
      );
      if (written.ok) return { type: "confirmed" };
      // 理由は拒否の後にリストを読んで決める（ADR 0016）。読めなくても拒否は確定しているので、理由なしで知らせる。
      const state = await lists
        .readServerState(target.groupId, target.listId)
        .catch(() => undefined);
      if (state === "no-access") return { type: "no-access" };
      return {
        type: "unreflected",
        reason: state === undefined ? "unknown" : unreflectedReason(state),
      };
    })(),
  );
}
