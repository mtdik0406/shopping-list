import {
  collection,
  doc,
  type Firestore,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import type { MemberDirectory } from "../application/member-directory";
import type { Nickname } from "../domain/nickname";
import type { UserUid } from "../domain/user-uid";
import { toObserveError } from "@/shared/firebase/observe-error";

export function firestoreMemberDirectory(db: Firestore): MemberDirectory {
  return {
    observeMembers(groupId, observer) {
      return onSnapshot(
        collection(db, "groups", groupId, "members"),
        (snapshot) => {
          observer.next(
            snapshot.docs.map((member) => ({
              uid: member.id as UserUid,
              nickname: member.get("nickname") as Nickname,
            })),
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    observeMemberUids(groupId, observer) {
      return onSnapshot(
        doc(db, "groups", groupId),
        // キャッシュにないことをサーバーが確かめても値は変わらないので、その知らせを受けるため。
        { includeMetadataChanges: true },
        (snapshot) => {
          // オフラインでキャッシュにないだけのときは、除外と区別できないので知らせない。
          if (!snapshot.exists() && snapshot.metadata.fromCache) return;
          observer.next((snapshot.get("memberUids") ?? []) as UserUid[]);
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    observeGroup(groupId, observer) {
      return onSnapshot(
        doc(db, "groups", groupId),
        (snapshot) => {
          // 文書がないときは知らせる値がない。グループの削除・除外は、同じ文書を購読する observeMemberUids で検知する。
          if (!snapshot.exists()) return;
          observer.next({
            roster: {
              adminUid: snapshot.get("adminUid") as UserUid,
              memberUids: snapshot.get("memberUids") as UserUid[],
            },
            activeInvitationId: snapshot.get("activeInvitationId") as
              string | null,
          });
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    async updateNickname(groupId, uid, nickname) {
      await updateDoc(doc(db, "groups", groupId, "members", uid), {
        nickname,
      });
    },
  };
}
