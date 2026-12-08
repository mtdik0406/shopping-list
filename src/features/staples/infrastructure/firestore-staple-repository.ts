import {
  collection,
  doc,
  type DocumentSnapshot,
  type Firestore,
  increment,
  onSnapshot,
  type Query,
  query,
  type Transaction,
  where,
} from "firebase/firestore";
import type {
  StapleEntry,
  StapleRepository,
} from "../application/staple-repository";
import type { StapleFields, StapleId } from "../domain/staple";
import type { UsualQuantity } from "../domain/usual-quantity";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StoreId } from "@/features/stores/domain/store";
import { toObserveError } from "@/shared/firebase/observe-error";
import { online, transact } from "@/shared/firebase/transaction";
import { type ProductName, toNameKey } from "@/shared/domain/product-name";
import type { Observer } from "@/shared/utils/observer";
import { err, ok } from "@/shared/utils/result";
import { sha256Hex } from "@/shared/utils/sha256";

function toStaple(snapshot: DocumentSnapshot): StapleEntry {
  return {
    id: snapshot.id as StapleId,
    storeId: snapshot.get("storeId") as StoreId,
    name: snapshot.get("name") as ProductName,
    usualQty: snapshot.get("usualQty") as UsualQuantity,
  };
}

/** 定番の文書 ID は `storeId + '/' + nameKey` の SHA-256（ADR 0012）。Rules も同じ値を確かめる。 */
async function stapleIdOf(storeId: StoreId, name: string): Promise<StapleId> {
  return (await sha256Hex(`${storeId}/${toNameKey(name)}`)) as StapleId;
}

function observeSorted(
  source: Query,
  observer: Observer<readonly StapleEntry[]>,
) {
  let answered = false;
  return onSnapshot(
    source,
    { includeMetadataChanges: true },
    (snapshot) => {
      // キャッシュが空なだけで「定番なし」と見せないよう、空のときはサーバーが一度応えるまで待つ。
      if (!snapshot.metadata.fromCache) answered = true;
      if (snapshot.empty && !answered) return;
      observer.next(
        snapshot.docs
          .map(toStaple)
          .sort((a, b) => a.name.localeCompare(b.name, "ja")),
      );
    },
    (error) => {
      observer.error(toObserveError(error));
    },
  );
}

export function firestoreStapleRepository(db: Firestore): StapleRepository {
  const staples = (groupId: GroupId) =>
    collection(db, "groups", groupId, "staples");
  const stapleRef = (groupId: GroupId, stapleId: StapleId) =>
    doc(staples(groupId), stapleId);
  const storeRef = (groupId: GroupId, storeId: StoreId) =>
    doc(db, "groups", groupId, "stores", storeId);

  /**
   * 移す先の文書が既にあれば書かずに拒否する。Rules は既にある文書への書き込みを通常の更新として許すので、
   * 重複の拒否はこの確認だけが守る（ADR 0017）。新しい文書を作るときは購入先の版を進める（ADR 0013）。
   */
  async function writeNew(
    tx: Transaction,
    groupId: GroupId,
    id: StapleId,
    { storeId, name, usualQty }: StapleFields,
  ) {
    const store = storeRef(groupId, storeId);
    const target = stapleRef(groupId, id);
    if (!(await tx.get(store)).exists())
      return err({ code: "store-not-found" } as const);
    const existing = await tx.get(target);
    if (existing.exists())
      return err({
        code: "staple-duplicate",
        name: existing.get("name") as ProductName,
      } as const);
    tx.set(target, { storeId, name, nameKey: toNameKey(name), usualQty });
    tx.update(store, { revision: increment(1) });
    return ok(id);
  }

  return {
    observeByStore(groupId, storeId, observer) {
      return observeSorted(
        query(staples(groupId), where("storeId", "==", storeId)),
        observer,
      );
    },

    observeAll(groupId, observer) {
      return observeSorted(staples(groupId), observer);
    },

    async create(groupId, staple) {
      const id = await stapleIdOf(staple.storeId, staple.name);
      return online(() =>
        transact(db, (tx) => writeNew(tx, groupId, id, staple)),
      );
    },

    async update(groupId, stapleId, staple) {
      const id = await stapleIdOf(staple.storeId, staple.name);
      const staysInSameDocument = id === stapleId;
      const current = stapleRef(groupId, stapleId);
      return online(() =>
        transact(db, async (tx) => {
          if (!(await tx.get(current)).exists())
            return err({ code: "staple-not-found" } as const);
          if (staysInSameDocument) {
            tx.update(current, {
              name: staple.name,
              usualQty: staple.usualQty,
            });
            return ok(id);
          }
          const written = await writeNew(tx, groupId, id, staple);
          if (written.ok) tx.delete(current);
          return written;
        }),
      );
    },

    delete(groupId, stapleId) {
      const ref = stapleRef(groupId, stapleId);
      return online(() =>
        transact(db, async (tx) => {
          if ((await tx.get(ref)).exists()) tx.delete(ref);
          return ok(undefined);
        }),
      );
    },
  };
}
