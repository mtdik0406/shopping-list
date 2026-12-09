// PoC-05 の計量（validation.md PoC-05）。Emulator は課金の回数を数えないので、SDK の呼び出しと、
// 購読がサーバーから受け取った文書を数え、公式の課金の規則（https://firebase.google.com/docs/firestore/pricing ）で
// 回数に直す。Rules の get()・exists() の読み取りは SDK から見えないので数えない。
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
let retries = 0;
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

/** 前回の呼び出しからの、トランザクションの本体の呼び直しの回数。 */
export function takeRetries(): number {
  const taken = retries;
  retries = 0;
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
    let last: Usage | undefined;
    const result = await m.runTransaction(
      db,
      (tx) => {
        if (last) retries++;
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
    if (last) addTo(usage, { ...last, reads: 0 });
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
 * 数えるのは、サーバーの結果で加わった・変わった文書、自分の書き込みが確定して届いた文書（値が同じでも
 * サーバーは送る）、0件の結果の1回。消された文書は課金の対象でないので数えない。
 * 変わって結果から外れた文書は課金の対象だが、計測する操作では起きないので数えない。
 */
export class Listeners {
  private reads = 0;
  private waiting: number;
  private lastEventAt = Date.now();
  private readonly stops: (() => void)[] = [];

  constructor(targets: readonly Target[]) {
    const m = sdk();
    this.waiting = targets.length;
    for (const target of targets) {
      let answered = false;
      const answer = () => {
        if (answered) return false;
        answered = true;
        this.waiting--;
        return true;
      };
      // 自分の書き込みで、確定を待っている文書。確定すると、値が変わらなくてもサーバーから届く。
      const pending = new Set<string>();
      if (target.type === "document") {
        let previous: string | undefined;
        this.stops.push(
          m.onSnapshot(target, { includeMetadataChanges: true }, (s) => {
            this.lastEventAt = Date.now();
            if (s.metadata.hasPendingWrites) {
              pending.add(s.ref.path);
              return;
            }
            if (s.metadata.fromCache) return;
            const current = JSON.stringify(s.data() ?? null);
            const acknowledged = pending.delete(s.ref.path);
            // 最初の応答は、文書がなくても1回とする。消された知らせは数えない。
            if (
              answer() ||
              (s.exists() && (acknowledged || current !== previous))
            )
              this.reads++;
            previous = current;
          }),
        );
      } else {
        this.stops.push(
          m.onSnapshot(target, { includeMetadataChanges: true }, (s) => {
            this.lastEventAt = Date.now();
            for (const change of s.docChanges({ includeMetadataChanges: true }))
              if (change.doc.metadata.hasPendingWrites)
                pending.add(change.doc.ref.path);
            if (s.metadata.fromCache) return;
            if (answer() && s.empty) this.reads++;
            // 値の変わった文書（キャッシュからサーバーの結果に移っただけの文書は含まない）。
            const changed = new Set(
              s
                .docChanges()
                .filter((c) => c.type !== "removed")
                .map((c) => c.doc.ref.path),
            );
            for (const change of s.docChanges({
              includeMetadataChanges: true,
            })) {
              const path = change.doc.ref.path;
              if (
                change.type === "removed" ||
                change.doc.metadata.hasPendingWrites
              )
                continue;
              if (pending.delete(path) || changed.has(path)) this.reads++;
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
    return taken;
  }

  /**
   * すべての購読がサーバーから一度応えた後、呼んでから知らせが quietMs の間届かなくなるまで待つ。
   * トランザクションは確定するまで知らせがない。
   */
  async settle(quietMs = 700): Promise<void> {
    const start = Date.now();
    for (;;) {
      const waited = Date.now() - Math.max(this.lastEventAt, start);
      if (this.waiting === 0 && waited >= quietMs) return;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(50, quietMs - waited)),
      );
    }
  }

  stop() {
    this.stops.forEach((stop) => {
      stop();
    });
  }
}
