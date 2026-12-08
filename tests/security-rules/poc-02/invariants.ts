import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  type Firestore,
  Timestamp,
} from "firebase/firestore";
import { expect } from "vitest";
import { MAX_GROUP_MEMBERS } from "@/features/groups/domain/group-roster";
import { INVITATION_TTL } from "../../support/constants";

/** 状態が active で期限内の招待（宛先の有無は問わない）。 */
export function isUnexpiredActive(invitation: Record<string, unknown>) {
  return (
    invitation.status === "active" &&
    (invitation.createdAt as Timestamp).toMillis() + INVITATION_TTL > Date.now()
  );
}

/**
 * 同時の操作の後に、グループについて常に成り立つべきことを確かめる（FR-003〜006）。
 * - メンバーは MAX_GROUP_MEMBERS 人以下で、全員の所属の印がこのグループを指す。
 * - メンバー文書の集合が memberUids と一致し、memberUids の先頭が管理者。
 * - activeInvitationId があれば、最後に作った招待を指す。有効な招待があれば、それを指す。
 * - 状態が active で期限内の招待は1件以下。
 * - 使用済み・取り消した招待に宛先が残っていない。
 */
export async function expectGroupInvariants(
  env: RulesTestEnvironment,
  groupId: string,
) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const group = await getDoc(doc(db, `groups/${groupId}`));
    const memberUids = group.get("memberUids") as string[];
    expect(memberUids.length).toBeLessThanOrEqual(MAX_GROUP_MEMBERS);
    expect(memberUids[0]).toBe(group.get("adminUid"));
    for (const uid of memberUids) {
      expect(
        (await getDoc(doc(db, `users/${uid}`))).get("currentGroupId"),
      ).toBe(groupId);
    }
    const members = await getDocs(collection(db, `groups/${groupId}/members`));
    expect(members.docs.map((d) => d.id).sort()).toEqual(
      [...memberUids].sort(),
    );
    const invitations = await getDocs(
      collection(db, `groups/${groupId}/invitations`),
    );
    const active = invitations.docs.filter((d) => isUnexpiredActive(d.data()));
    expect(active.length).toBeLessThanOrEqual(1);
    const activeInvitationId = group.get("activeInvitationId") as string | null;
    if (active[0]) expect(activeInvitationId).toBe(active[0].id);
    if (activeInvitationId !== null) {
      const latest = invitations.docs.reduce((a, b) =>
        (a.get("createdAt") as Timestamp).toMillis() >=
        (b.get("createdAt") as Timestamp).toMillis()
          ? a
          : b,
      );
      expect(activeInvitationId).toBe(latest.id);
    }
    for (const invitation of invitations.docs) {
      if (invitation.get("status") !== "active") {
        expect(invitation.get("inviteeEmail")).toBeUndefined();
      }
    }
  });
}
