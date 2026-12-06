import { initializeApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  waitForPendingWrites,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  addItem,
  closeList,
  createList,
  createStore,
  deleteList,
  newOpId,
  setPurchasedBlind,
} from "../../../support/poc-01/operations";
import { assertDemoProject } from "../../../support/demo-project";
import type { ClientEvent, Operation, OperationRecord } from "./protocol";

let db: Firestore | undefined;
let uid = "";
const log: ClientEvent[] = [];
const RECORDS = "poc-01-operation-records";

function firestore(): Firestore {
  if (!db) throw new Error("start() を先に呼ぶ");
  return db;
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : String(error);
}

function settle(label: string, promise: Promise<unknown>) {
  promise.then(
    (value) =>
      log.push({
        kind: "settled",
        label,
        ok: true,
        value: value ?? null,
        code: null,
      }),
    (error: unknown) =>
      log.push({
        kind: "settled",
        label,
        ok: false,
        value: null,
        code: codeOf(error),
      }),
  );
}

function loadRecords(): OperationRecord[] {
  return JSON.parse(localStorage.getItem(RECORDS) ?? "[]") as OperationRecord[];
}

function saveRecords(records: OperationRecord[]) {
  localStorage.setItem(RECORDS, JSON.stringify(records));
}

function perform(operation: Operation): Promise<unknown> {
  const db = firestore();
  switch (operation.name) {
    case "createStore":
      return createStore(db, operation.groupId, operation.storeName);
    case "createList":
      return createList(
        db,
        operation.groupId,
        operation.storeId,
        operation.listName,
      );
    case "addItem":
      return addItem(
        db,
        operation.groupId,
        operation.listId,
        operation.item,
        newOpId(uid),
      );
    case "closeList":
      return closeList(db, operation.groupId, operation.listId);
    case "deleteList":
      return deleteList(db, operation.groupId, operation.listId);
  }
}

function send(record: OperationRecord) {
  return setPurchasedBlind(
    firestore(),
    record.groupId,
    record.listId,
    record.itemId,
    record.purchased,
    record.opId,
  );
}

function update(opId: string, change: Partial<OperationRecord>) {
  saveRecords(
    loadRecords().map((r) => (r.opId === opId ? { ...r, ...change } : r)),
  );
}

type Reason = OperationRecord["reason"];

/** 今のサーバーのリストの状態から、反映されていない理由を読む。読めないときは undefined。 */
async function reasonFromList(
  record: OperationRecord,
): Promise<Reason | undefined> {
  try {
    const list = await getDocFromServer(
      doc(firestore(), `groups/${record.groupId}/lists/${record.listId}`),
    );
    if (!list.exists() || list.get("status") === "deleting")
      return "list-deleted";
    return list.get("status") === "active" ? null : "list-closed";
  } catch (error) {
    const code = codeOf(error);
    if (code === "permission-denied") return "no-access";
    if (code === "unavailable") return undefined;
    throw error;
  }
}

/**
 * 前の起動で送った操作の結果を、今のサーバーの状態から決める。拒否されたかどうかは分からないので、
 * 自分の操作 ID が商品に残っていれば確定、リストが終了・削除されていれば未反映、それ以外は不明とする。
 */
async function judge(
  record: OperationRecord,
): Promise<Partial<OperationRecord>> {
  try {
    const item = await getDocFromServer(
      doc(
        firestore(),
        `groups/${record.groupId}/lists/${record.listId}/items/${record.itemId}`,
      ),
    );
    if (item.get("lastOpId") === record.opId) return { state: "confirmed" };
  } catch (error) {
    const code = codeOf(error);
    if (code === "permission-denied")
      return { state: "unknown", reason: "no-access" };
    if (code === "unavailable") return {};
    throw error;
  }
  const reason = await reasonFromList(record);
  if (reason === undefined) return {};
  if (reason === "list-deleted" || reason === "list-closed")
    return { state: "not-applied", reason };
  return { state: "unknown", reason };
}

/** この起動で送った操作。結果は SDK の Promise で分かる。 */
const inFlight = new Map<string, Promise<void>>();

/**
 * 送信待ちがなくなった後に、結果の決まっていない記録を照合する。
 * 送り直しは SDK に任せ、記録からは送らない（送信を2系統にしない）。
 */
async function reconcile(): Promise<OperationRecord[]> {
  await waitForPendingWrites(firestore());
  await Promise.all(inFlight.values());
  for (const record of loadRecords().filter((r) => r.state === "pending")) {
    update(record.opId, await judge(record));
  }
  return loadRecords();
}

window.client = {
  start(options) {
    try {
      assertDemoProject(options.projectId);
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
    uid = options.uid;
    const app = initializeApp({ projectId: options.projectId, apiKey: "demo" });
    db = initializeFirestore(app, {
      localCache: options.persistent
        ? persistentLocalCache()
        : memoryLocalCache(),
    });
    connectFirestoreEmulator(db, options.host, options.port, {
      mockUserToken: {
        user_id: options.uid,
        email: `${options.uid}@example.com`,
        email_verified: true,
        firebase: { sign_in_provider: "google.com", identities: {} },
      },
    });
    return Promise.resolve();
  },
  watch(path) {
    onSnapshot(
      doc(firestore(), path),
      { includeMetadataChanges: true },
      (snapshot) => {
        log.push({
          kind: "snapshot",
          path,
          exists: snapshot.exists(),
          data: snapshot.data() ?? null,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          fromCache: snapshot.metadata.fromCache,
        });
      },
      (error) => {
        log.push({ kind: "listen-error", path, code: codeOf(error) });
      },
    );
  },
  commit(label, writes) {
    const batch = writeBatch(firestore());
    for (const write of writes) {
      const ref = doc(firestore(), write.path);
      if (write.type === "update") batch.update(ref, write.data);
      else batch.delete(ref);
    }
    settle(label, batch.commit());
  },
  run(label, operation) {
    settle(label, perform(operation));
  },
  check(groupId, listId, itemId, purchased) {
    const record: OperationRecord = {
      opId: newOpId(uid),
      groupId,
      listId,
      itemId,
      purchased,
      state: "pending",
      reason: null,
    };
    saveRecords([...loadRecords(), record]);
    const sent = send(record);
    settle("チェック", sent);
    inFlight.set(
      record.opId,
      sent.then(
        () => {
          update(record.opId, { state: "confirmed" });
        },
        async (error: unknown) => {
          if (codeOf(error) !== "permission-denied") return;
          update(record.opId, {
            state: "rejected",
            reason: (await reasonFromList(record)) ?? null,
          });
        },
      ),
    );
  },
  reconcile() {
    reconcile().then(
      (records) => log.push({ kind: "reconciled", records }),
      (error: unknown) =>
        log.push({
          kind: "settled",
          label: "照合",
          ok: false,
          value: null,
          code: codeOf(error),
        }),
    );
  },
  waitForPendingWrites() {
    waitForPendingWrites(firestore()).then(
      () => log.push({ kind: "pending-writes-settled", ok: true, code: null }),
      (error: unknown) =>
        log.push({
          kind: "pending-writes-settled",
          ok: false,
          code: codeOf(error),
        }),
    );
  },
  records: loadRecords,
  events: () => structuredClone(log),
};
