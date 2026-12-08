import {
  collection,
  doc,
  type DocumentSnapshot,
  type Firestore,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import type { StoreRepository } from "../application/store-repository";
import {
  isReferencingListStatus,
  type StoreId,
  type StoreName,
  type StoreOption,
} from "../domain/store";
import type { GroupId } from "@/features/groups/domain/group-id";
import { toObserveError } from "@/shared/firebase/observe-error";
import { online, transact } from "@/shared/firebase/transaction";
import { err, ok } from "@/shared/utils/result";
import { sha256Hex } from "@/shared/utils/sha256";

function toStore(snapshot: DocumentSnapshot): StoreOption {
  return {
    id: snapshot.id as StoreId,
    name: snapshot.get("name") as StoreName,
    iconKey: snapshot.get("iconKey") as string | null,
  };
}

/** 名前の索引の文書 ID。Rules の `hashing.sha256(name).toHexString()` と同じ大文字の16進（ADR 0013）。 */
function nameKey(name: string): Promise<string> {
  return sha256Hex(name);
}

/** 使用中の表示と削除の判定で、同じ文書を参照として数える（FR-012）。 */
function isReference(
  collectionName: "lists" | "staples",
  snapshot: DocumentSnapshot,
): boolean {
  return (
    collectionName === "staples" ||
    isReferencingListStatus(snapshot.get("status"))
  );
}

export function firestoreStoreRepository(db: Firestore): StoreRepository {
  const stores = (groupId: GroupId) =>
    collection(db, "groups", groupId, "stores");
  const storeRef = (groupId: GroupId, storeId: StoreId) =>
    doc(stores(groupId), storeId);
  const nameRef = async (groupId: GroupId, name: string) =>
    doc(db, "groups", groupId, "storeNames", await nameKey(name));

  return {
    observeAll(groupId, observer) {
      let answered = false;
      return onSnapshot(
        stores(groupId),
        { includeMetadataChanges: true },
        (snapshot) => {
          // キャッシュが空なだけで「購入先がない」と見せないよう、空のときはサーバーが一度応えるまで待つ。
          if (!snapshot.metadata.fromCache) answered = true;
          if (snapshot.empty && !answered) return;
          observer.next(
            snapshot.docs
              .map(toStore)
              .sort((a, b) => a.name.localeCompare(b.name, "ja")),
          );
        },
        (error) => {
          observer.error(toObserveError(error));
        },
      );
    },

    observeReferencedIds(groupId, observer) {
      // キャッシュにないリスト・定番の参照を見落として「未使用」と見せないよう、両方のサーバーの応答を待つ。
      const referenced: Record<"lists" | "staples", Set<StoreId> | undefined> =
        { lists: undefined, staples: undefined };
      let stopped = false;
      const unsubscribes = (["lists", "staples"] as const).map((name) =>
        onSnapshot(
          collection(db, "groups", groupId, name),
          { includeMetadataChanges: true },
          (snapshot) => {
            if (snapshot.metadata.fromCache && !referenced[name]) return;
            referenced[name] = new Set(
              snapshot.docs
                .filter((d) => isReference(name, d))
                .map((d) => d.get("storeId") as StoreId),
            );
            const { lists, staples } = referenced;
            if (lists && staples)
              observer.next(new Set([...lists, ...staples]));
          },
          (error) => {
            if (stopped) return;
            stopped = true;
            observer.error(toObserveError(error));
          },
        ),
      );
      return () => {
        unsubscribes.forEach((unsubscribe) => {
          unsubscribe();
        });
      };
    },

    async create(groupId, { name, iconKey }) {
      const store = doc(stores(groupId));
      const index = await nameRef(groupId, name);
      return online(() =>
        transact(db, async (tx) => {
          if ((await tx.get(index)).exists())
            return err({ code: "store-duplicate" } as const);
          tx.set(store, { name, iconKey, revision: 0 });
          tx.set(index, { storeId: store.id });
          return ok(store.id as StoreId);
        }),
      );
    },

    async update(groupId, storeId, { name, iconKey }) {
      const store = storeRef(groupId, storeId);
      const newIndex = await nameRef(groupId, name);
      return online(() =>
        transact(db, async (tx) => {
          const current = await tx.get(store);
          if (!current.exists())
            return err({ code: "store-not-found" } as const);
          const currentName = current.get("name") as string;
          if (currentName === name) {
            if (current.get("iconKey") !== iconKey)
              tx.update(store, { iconKey });
            return ok(undefined);
          }
          if ((await tx.get(newIndex)).exists())
            return err({ code: "store-duplicate" } as const);
          const oldIndex = await nameRef(groupId, currentName);
          tx.update(store, { name, iconKey });
          tx.delete(oldIndex);
          tx.set(newIndex, { storeId });
          return ok(undefined);
        }),
      );
    },

    // 購入先の版を読んでから参照を探す。探した後に参照が作られると版が進むので、
    // このトランザクションは失敗して読み直す（ADR 0013）。
    delete(groupId, storeId) {
      const store = storeRef(groupId, storeId);
      // 削除中のリストは数えないので、件数を絞らずに読んで、表示と同じ判定で数える。
      const hasReferenceIn = async (name: "lists" | "staples") =>
        (
          await getDocsFromServer(
            query(
              collection(db, "groups", groupId, name),
              where("storeId", "==", storeId),
            ),
          )
        ).docs.some((d) => isReference(name, d));
      return online(() =>
        transact(db, async (tx) => {
          const current = await tx.get(store);
          if (!current.exists()) return ok(undefined);
          const [referencedByList, referencedByStaple] = await Promise.all([
            hasReferenceIn("lists"),
            hasReferenceIn("staples"),
          ]);
          if (referencedByList || referencedByStaple)
            return err({ code: "store-in-use" } as const);
          tx.delete(store);
          tx.delete(await nameRef(groupId, current.get("name") as string));
          return ok(undefined);
        }),
      );
    },
  };
}
