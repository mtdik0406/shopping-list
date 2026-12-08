import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import type { InvitationRepository } from "../application/invitation-repository";
import {
  type InvitationId,
  type InvitationStatus,
  type InviteeEmail,
  isInvitationUnexpired,
} from "../domain/invitation";
import type { GroupId } from "@/features/groups/domain/group-id";
import { isGroupFull } from "@/features/groups/domain/group-roster";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { isPermissionDenied } from "@/shared/firebase/error-code";
import { toObserveError } from "@/shared/firebase/observe-error";
import { err, ok } from "@/shared/utils/result";

// トランザクションの書き込みはサーバーの時刻を返さないので、作成した招待を読み直す。
// 招待はもうできているので、読み直せなくても失敗とは扱わず、端末の時刻で見積もる。
async function serverCreatedAt(ref: DocumentReference): Promise<Date> {
  try {
    return createdAtOf(await getDoc(ref));
  } catch {
    return new Date();
  }
}

// 作成直後はサーバーの時刻が決まっていないので、端末の見積もりを使う。
function createdAtOf(snapshot: DocumentSnapshot): Date {
  const value = snapshot.get("createdAt", {
    serverTimestamps: "estimate",
  }) as Timestamp | null;
  if (!(value instanceof Timestamp))
    throw new Error("招待の作成時刻が時刻ではない");
  return value.toDate();
}

export function firestoreInvitationRepository(
  db: Firestore,
): InvitationRepository {
  const groupRef = (groupId: GroupId) => doc(db, "groups", groupId);
  const invitationRef = (groupId: GroupId, id: string) =>
    doc(groupRef(groupId), "invitations", id);

  return {
    observe(groupId, invitationId, observer) {
      return onSnapshot(
        invitationRef(groupId, invitationId),
        (snapshot) => {
          if (!snapshot.exists()) {
            observer.next(null);
            return;
          }
          observer.next({
            id: invitationId,
            status: snapshot.get("status") as InvitationStatus,
            inviteeEmail: (snapshot.get("inviteeEmail") ??
              null) as InviteeEmail | null,
            createdAt: createdAtOf(snapshot),
          });
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    async create(groupId, inviteeEmail) {
      const group = groupRef(groupId);
      const created = doc(collection(group, "invitations"));
      // 前の招待の宛先を消そうとした試みが拒否されたかを catch で見分ける。let だと、関数の中での書き換えを
      // 型の検査が追えず、catch では常に false とみなされるので、オブジェクトで持つ。
      const attempt = { erasing: false };
      let result;
      try {
        result = await runTransaction(db, async (tx) => {
          // 競合すると SDK がこの関数を実行し直すので、試みごとに戻す。
          attempt.erasing = false;
          const current = await tx.get(group);
          if (
            isGroupFull({
              adminUid: current.get("adminUid") as UserUid,
              memberUids: current.get("memberUids") as UserUid[],
            })
          )
            return err({ code: "group-full" } as const);
          const previousId = current.get("activeInvitationId") as string | null;
          if (previousId !== null) {
            const previousRef = invitationRef(groupId, previousId);
            const previous = await tx.get(previousRef);
            const hasInvitee = previous.get("inviteeEmail") !== undefined;
            if (hasInvitee) {
              const stillValid =
                previous.get("status") === "active" &&
                isInvitationUnexpired(createdAtOf(previous), new Date());
              if (stillValid)
                return err({ code: "invitation-exists" } as const);
              // 期限切れの判定はサーバーの時刻による。期限内なら Rules が拒否する（FR-006）。
              attempt.erasing = true;
              tx.update(previousRef, { inviteeEmail: deleteField() });
            }
          }
          tx.set(created, {
            inviteeEmail,
            createdAt: serverTimestamp(),
            status: "active",
          });
          tx.update(group, { activeInvitationId: created.id });
          return ok(undefined);
        });
      } catch (error) {
        // 端末の時刻が進んでいて、サーバーの時刻では前の招待がまだ有効だった。
        if (attempt.erasing && isPermissionDenied(error))
          return err({ code: "invitation-exists" } as const);
        throw error;
      }
      if (!result.ok) return result;
      return ok({
        id: created.id as InvitationId,
        createdAt: await serverCreatedAt(created),
      });
    },

    revoke(groupId, invitationId) {
      const ref = invitationRef(groupId, invitationId);
      return runTransaction(db, async (tx) => {
        const invitation = await tx.get(ref);
        if (invitation.get("status") !== "active")
          return err({ code: "not-active" } as const);
        tx.update(ref, { status: "revoked", inviteeEmail: deleteField() });
        return ok(undefined);
      });
    },

    async eraseExpiredInvitee(groupId, invitationId) {
      try {
        await updateDoc(invitationRef(groupId, invitationId), {
          inviteeEmail: deleteField(),
        });
        return ok(undefined);
      } catch (error) {
        if (isPermissionDenied(error))
          return err({ code: "still-valid" } as const);
        throw error;
      }
    },

    async readForInvitee(groupId, invitationId) {
      try {
        const snapshot = await getDoc(invitationRef(groupId, invitationId));
        if (!snapshot.exists()) return { type: "unreadable" };
        return {
          type: "readable",
          status: snapshot.get("status") as InvitationStatus,
          createdAt: createdAtOf(snapshot),
        };
      } catch (error) {
        if (isPermissionDenied(error)) return { type: "unreadable" };
        throw error;
      }
    },

    async join(uid, groupId, invitationId, nickname) {
      const userRef = doc(db, "users", uid);
      const ref = invitationRef(groupId, invitationId);
      try {
        return await runTransaction(db, async (tx) => {
          const user = await tx.get(userRef);
          const current = user.get("currentGroupId") as string | null;
          if (current === groupId) return ok("already-member" as const);
          if (current !== null)
            return err({ code: "already-in-group" } as const);
          // 本人は参加の前にグループを読めないので、競合は招待と本人の users の版で検出する（ADR 0010）。
          await tx.get(ref);
          tx.update(groupRef(groupId), {
            memberUids: arrayUnion(uid),
            activeInvitationId: null,
          });
          tx.set(doc(groupRef(groupId), "members", uid), {
            uid,
            role: "member",
            nickname,
            joinedAt: serverTimestamp(),
            invitationId,
          });
          tx.update(userRef, { currentGroupId: groupId });
          tx.update(ref, {
            status: "consumed",
            consumedAt: serverTimestamp(),
            inviteeEmail: deleteField(),
          });
          return ok("joined" as const);
        });
      } catch (error) {
        if (isPermissionDenied(error))
          return err({ code: "unavailable" } as const);
        throw error;
      }
    },
  };
}
