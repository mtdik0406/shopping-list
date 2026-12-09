// PoC-05 の計量（validation.md PoC-05）。Emulator は課金の回数を数えないので、SDK の呼び出しと、
// 購読がサーバーから受け取った文書を数え、公式の課金の規則（validation.md PoC-05）で回数に直す。
// この試験のファイルが vi.mock で firebase/firestore を instrument に差し替え、アプリの Repository の呼び出しも数える。
import type * as Firestore from "firebase/firestore";

type FirestoreModule = typeof Firestore;

export interface Usage {
  reads: number;
  writes: number;
  deletes: number;
}

const zero = (): Usage => ({ reads: 0, writes: 0, deletes: 0 });

let usage = zero();
let original: FirestoreModule | undefined;

function sdk(): FirestoreModule {
  if (!original)
    throw new Error("firebase/firestore を instrument で差し替えていない");
  return original;
}

/** 前回の呼び出しからの回数。 */
export function takeUsage(): Usage {
  const taken = usage;
  usage = zero();
  return taken;
}

function countWrites(tally: Usage, kind: "write" | "delete") {
  if (kind === "write") tally.writes++;
  else tally.deletes++;
}

function addTo(target: Usage, source: Usage) {
  target.reads += source.reads;
  target.writes += source.writes;
  target.deletes += source.deletes;
}

/**
 * 読み取り：文書の読み取りは1回、クエリは結果の文書の数（0件でも1回）。トランザクションは試みごとに読んだ数。
 * 書き込み・削除：確定した書き込みの文書の数（トランザクションは最後の試み）。
 */
export function instrument(m: FirestoreModule): FirestoreModule {
  original = m;
  const readDoc =
    <A extends unknown[]>(
      read: (...args: A) => Promise<Firestore.DocumentSnapshot>,
    ) =>
    async (...args: A) => {
      const snapshot = await read(...args);
      if (!snapshot.metadata.fromCache) usage.reads++;
      return snapshot;
    };
  const readQuery =
    <A extends unknown[]>(
      read: (...args: A) => Promise<Firestore.QuerySnapshot>,
    ) =>
    async (...args: A) => {
      const snapshot = await read(...args);
      if (!snapshot.metadata.fromCache)
        usage.reads += Math.max(1, snapshot.size);
      return snapshot;
    };

  function writeBatch(db: Firestore.Firestore): Firestore.WriteBatch {
    const batch = m.writeBatch(db);
    const pending = zero();
    const wrapped = {
      set: (...args: unknown[]) => {
        countWrites(pending, "write");
        (batch.set as (...a: unknown[]) => unknown)(...args);
        return wrapped;
      },
      update: (...args: unknown[]) => {
        countWrites(pending, "write");
        (batch.update as (...a: unknown[]) => unknown)(...args);
        return wrapped;
      },
      delete: (ref: Firestore.DocumentReference) => {
        countWrites(pending, "delete");
        batch.delete(ref);
        return wrapped;
      },
      commit: async () => {
        await batch.commit();
        addTo(usage, pending);
      },
    };
    return wrapped as unknown as Firestore.WriteBatch;
  }

  async function runTransaction<T>(
    db: Firestore.Firestore,
    body: (tx: Firestore.Transaction) => Promise<T>,
    options?: Firestore.TransactionOptions,
  ): Promise<T> {
    let last = zero();
    const result = await m.runTransaction(
      db,
      (tx) => {
        const attempt = zero();
        last = attempt;
        const wrapped = {
          get: async (ref: Firestore.DocumentReference) => {
            const snapshot = await tx.get(ref);
            // 試みが失敗しても、読んだ分は数える。
            usage.reads++;
            return snapshot;
          },
          set: (...args: unknown[]) => {
            countWrites(attempt, "write");
            (tx.set as (...a: unknown[]) => unknown)(...args);
            return wrapped;
          },
          update: (...args: unknown[]) => {
            countWrites(attempt, "write");
            (tx.update as (...a: unknown[]) => unknown)(...args);
            return wrapped;
          },
          delete: (ref: Firestore.DocumentReference) => {
            countWrites(attempt, "delete");
            tx.delete(ref);
            return wrapped;
          },
        };
        return body(wrapped as unknown as Firestore.Transaction);
      },
      options,
    );
    addTo(usage, { ...last, reads: 0 });
    return result;
  }

  const overrides = {
    getDoc: readDoc(m.getDoc),
    getDocFromServer: readDoc(m.getDocFromServer),
    getDocs: readQuery(m.getDocs),
    getDocsFromServer: readQuery(m.getDocsFromServer),
    getCountFromServer: async (
      ...args: Parameters<typeof m.getCountFromServer>
    ) => {
      const snapshot = await m.getCountFromServer(...args);
      // 索引の 1000 件までの集計は1回（https://firebase.google.com/docs/firestore/pricing ）。
      usage.reads++;
      return snapshot;
    },
    setDoc: (async (...args: Parameters<typeof m.setDoc>) => {
      await m.setDoc(...args);
      usage.writes++;
    }) as typeof m.setDoc,
    updateDoc: (async (...args: Parameters<typeof m.updateDoc>) => {
      await (m.updateDoc as (...a: unknown[]) => Promise<void>)(...args);
      usage.writes++;
    }) as typeof m.updateDoc,
    deleteDoc: async (ref: Firestore.DocumentReference) => {
      await m.deleteDoc(ref);
      usage.deletes++;
    },
    writeBatch,
    runTransaction,
  };
  // 差し替えた関数は、元の関数の型の多重定義を満たさないので、型を合わせる。
  return { ...m, ...overrides } as unknown as FirestoreModule;
}

type Target = Firestore.DocumentReference | Firestore.Query;

/**
 * 端末が開いている購読の、サーバーから受け取った文書の数。同じクエリの購読は SDK が1つにまとめるので
 * （@firebase/firestore の eventManagerListen）、端末ごとに異なるクエリを1つずつ開く。
 * 数えるのは、サーバーの結果で加わった・変わった文書（自分の未確定の書き込みは除く）と、0件の結果の1回。
 * 消された文書は課金の対象でないので、別に数える。
 */
export class Listeners {
  reads = 0;
  removed = 0;
  private lastEventAt = Date.now();
  private readonly stops: (() => void)[] = [];

  constructor(targets: readonly Target[]) {
    const m = sdk();
    for (const target of targets) {
      if (target.type === "document") {
        let previous: string | undefined;
        this.stops.push(
          m.onSnapshot(target, { includeMetadataChanges: true }, (s) => {
            this.lastEventAt = Date.now();
            if (s.metadata.fromCache || s.metadata.hasPendingWrites) return;
            const current = JSON.stringify(s.data() ?? null);
            if (current !== previous) this.reads++;
            previous = current;
          }),
        );
      } else {
        let answered = false;
        this.stops.push(
          m.onSnapshot(target, { includeMetadataChanges: true }, (s) => {
            this.lastEventAt = Date.now();
            if (s.metadata.fromCache) return;
            if (!answered && s.empty) this.reads++;
            answered = true;
            for (const change of s.docChanges()) {
              if (change.type === "removed") this.removed++;
              else if (!change.doc.metadata.hasPendingWrites) this.reads++;
            }
          }),
        );
      }
    }
  }

  /** 前回の呼び出しからの読み取りの数。 */
  take(): number {
    const taken = this.reads;
    this.reads = 0;
    this.removed = 0;
    return taken;
  }

  /** 呼んだ後に、知らせが quietMs の間届かなくなるまで待つ。トランザクションは確定するまで知らせがない。 */
  async settle(quietMs = 700): Promise<void> {
    const start = Date.now();
    for (;;) {
      const waited = Date.now() - Math.max(this.lastEventAt, start);
      if (waited >= quietMs) return;
      await new Promise((resolve) => setTimeout(resolve, quietMs - waited));
    }
  }

  stop() {
    this.stops.forEach((stop) => {
      stop();
    });
  }
}
