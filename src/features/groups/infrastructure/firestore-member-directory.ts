import {
  collection,
  doc,
  type Firestore,
  onSnapshot,
} from "firebase/firestore";
import type { MemberDirectory } from "../application/member-directory";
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
              nickname: member.get("nickname") as string,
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
  };
}
