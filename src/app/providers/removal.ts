import { useRouter } from "vue-router";
import { useSessionStore } from "./session";
import { isGroupMember } from "@/features/groups/domain/member-uids";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { ObserveError } from "@/shared/utils/observer";

type MembershipCheck = "removed" | "member" | "unknown";

/**
 * 購読しているグループから除外されたら、起動時と同じ振り分けで S-35 を開く（ui.md 3.3）。
 * 所属を確かめられないときと、除外ではない失敗のときは markFailed を呼ぶ。
 */
export function useRemovalCheck(viewerUid: UserUid, markFailed: () => void) {
  const session = useSessionStore();
  const router = useRouter();
  let pending: Promise<MembershipCheck> | undefined;

  // 重なった呼び出しは同じ結果を待つ。
  function leaveIfRemoved(): Promise<MembershipCheck> {
    pending ??= (async (): Promise<MembershipCheck> => {
      try {
        await session.refreshMembership();
        if (session.membership.type === "member") return "member";
        // 一覧を開いているときも振り分けを通すため、同じ場所でも移動し直す。
        await router.replace({ name: "lists", force: true });
        return "removed";
      } catch {
        return "unknown";
      }
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  async function fail(error: ObserveError) {
    if (
      error.code === "permission-denied" &&
      (await leaveIfRemoved()) === "removed"
    )
      return;
    markFailed();
  }

  // 除外されても、開いている購読は拒否されないことがあるので、メンバーの一覧で検知する。
  async function checkMembers(memberUids: readonly UserUid[]) {
    if (isGroupMember(memberUids, viewerUid)) return;
    if ((await leaveIfRemoved()) === "unknown") markFailed();
  }

  return { fail, checkMembers };
}
