import type { ItemId } from "./item";
import type { ListId } from "./list";
import type { OpId } from "./op-id";
import {
  type ListServerState,
  type UnreflectedReason,
  unreflectedReason,
} from "./unreflected";
import type { GroupId } from "@/features/groups/domain/group-id";

/**
 * 端末に残す購入チェックの操作記録（ADR 0016）。送信は SDK だけが行い、記録は結果を決めるためだけに使う。
 * pending：結果が決まっていない。failed：照合が通信の不調で決まらない。
 * unreflected・unknown：利用者が確認するまで残す（ui.md 6.1）。
 */
export interface SyncRecord {
  readonly opId: OpId;
  readonly groupId: GroupId;
  readonly listId: ListId;
  readonly itemId: ItemId;
  readonly listName: string;
  readonly itemName: string;
  readonly purchased: boolean;
  /** 結果の決まっていない一続きのチェックの、最初のチェックの前の値。 */
  readonly before: boolean;
  readonly state: "pending" | "failed" | "unreflected" | "unknown";
  readonly reason: UnreflectedReason | null;
  /** もう一度押して元の値に戻した。結果を知らせない（ui.md 6.1「未送信」）。 */
  readonly reverted: boolean;
  /** オフラインの間に押した、または送れないまま止まった。送れていないことを示す。 */
  readonly queued: boolean;
}

export type NewCheck = Pick<
  SyncRecord,
  | "opId"
  | "groupId"
  | "listId"
  | "itemId"
  | "listName"
  | "itemName"
  | "purchased"
  | "before"
  | "queued"
>;

/** 記録の結果。no-access は所属がないことで、S-35 で伝えるので記録を残さない（ui.md 6.1）。 */
export type CheckResult =
  | { readonly type: "confirmed" }
  | { readonly type: "unreflected"; readonly reason: UnreflectedReason }
  | { readonly type: "unknown" }
  | { readonly type: "no-access" }
  | { readonly type: "failed" }
  /** この端末の書き込みがまだ届いていない。決めずに、次の照合に回す。 */
  | { readonly type: "pending" };

/** 前の起動の記録を照合するときに、サーバーから読んだ値。 */
export type ServerView =
  | {
      readonly type: "readable";
      /** 商品がなければ null。 */
      readonly lastOpId: string | null;
      readonly list: ListServerState;
    }
  | { readonly type: "no-access" }
  | { readonly type: "pending" };

function isOpen(record: SyncRecord): boolean {
  return (
    (record.state === "pending" || record.state === "failed") &&
    !record.reverted
  );
}

function sameItem(a: Pick<SyncRecord, "listId" | "itemId">, b: typeof a) {
  return a.listId === b.listId && a.itemId === b.itemId;
}

/**
 * チェックを記録に加える。同じ商品に結果の決まっていないチェックがあれば、その前の値を引き継ぎ、
 * 元の値に戻したなら、一続きのチェックをすべて元に戻したものにする。
 */
export function addCheck(
  records: readonly SyncRecord[],
  check: NewCheck,
): SyncRecord[] {
  const chain = records.filter((r) => isOpen(r) && sameItem(r, check));
  const before = chain[0]?.before ?? check.before;
  const reverted = chain.length > 0 && check.purchased === before;
  return [
    ...records.map((r) =>
      reverted && chain.includes(r) ? { ...r, reverted: true } : r,
    ),
    { ...check, before, state: "pending", reason: null, reverted },
  ];
}

/** 結果を記録に当てる。確定・所属なし・元に戻したものの未反映は、記録から消す。 */
export function settleCheck(
  records: readonly SyncRecord[],
  opId: OpId,
  result: CheckResult,
): SyncRecord[] {
  return records.flatMap((r): SyncRecord[] => {
    if (r.opId !== opId) return [r];
    switch (result.type) {
      case "confirmed":
      case "no-access":
        return [];
      case "failed":
        return [{ ...r, state: "failed" }];
      case "pending":
        return [r];
      case "unreflected":
        return r.reverted
          ? []
          : [{ ...r, state: "unreflected", reason: result.reason }];
      case "unknown":
        return r.reverted ? [] : [{ ...r, state: "unknown", reason: null }];
    }
  });
}

/**
 * 前の起動の記録を、今のサーバーの状態から決める（ADR 0016「前の起動の記録」）。
 * 拒否されたかは分からないので、商品に自分の操作 ID が残っていれば確定、リストが終了・削除されていれば未反映、
 * それ以外は不明とする。
 */
export function judgeRecorded(opId: OpId, view: ServerView): CheckResult {
  if (view.type !== "readable") return view;
  if (view.lastOpId === opId) return { type: "confirmed" };
  if (view.list === "active") return { type: "unknown" };
  return { type: "unreflected", reason: unreflectedReason(view.list) };
}

/**
 * 結果の決まっていない記録を、送れていないものにする。opId を省くとすべて
 * （オフラインになったとき・前の起動の記録）。
 */
export function queueOpen(
  records: readonly SyncRecord[],
  opId?: OpId,
): SyncRecord[] {
  return records.map((r) =>
    r.state === "pending" &&
    !r.queued &&
    (opId === undefined || r.opId === opId)
      ? { ...r, queued: true }
      : r,
  );
}

/** 照合する記録。この起動で送り、SDK の結果を待っているものは除く。 */
export function recordsToReconcile(
  records: readonly SyncRecord[],
  inFlight: ReadonlySet<string>,
): SyncRecord[] {
  return records.filter((r) => isOpen(r) && !inFlight.has(r.opId));
}

function unsentRecords(records: readonly SyncRecord[]) {
  return records.filter(
    (r) => r.state === "pending" && r.queued && !r.reverted,
  );
}

/** 行に「未送信」を出す商品（ui.md 6.1）。同じ商品のチェックが続いても1つと数える。 */
export function unsentItemIds(
  records: readonly SyncRecord[],
  listId: ListId,
): ReadonlySet<ItemId> {
  return new Set(
    unsentRecords(records)
      .filter((r) => r.listId === listId)
      .map((r) => r.itemId),
  );
}

/** 一覧のカードに「未送信あり」を出すリスト（ui.md S-10）。 */
export function listsWithUnsent(
  records: readonly SyncRecord[],
): ReadonlySet<ListId> {
  return new Set(unsentRecords(records).map((r) => r.listId));
}

/** ログアウトで失われる、結果の決まっていないチェックの数（ui.md S-36）。 */
export function countOpen(records: readonly SyncRecord[]): number {
  return new Set(records.filter(isOpen).map((r) => `${r.listId}/${r.itemId}`))
    .size;
}

/** 同期状態の帯（ui.md 6.1・6.2）。 */
export interface SyncState {
  readonly offline: boolean;
  readonly unsent: number;
  /** オンラインで、送れていないチェックがある。 */
  readonly sending: boolean;
  readonly failed: number;
  readonly unreflected: readonly SyncRecord[];
  readonly unknown: readonly SyncRecord[];
}

export function toSyncState(
  records: readonly SyncRecord[],
  offline: boolean,
): SyncState {
  const unsent = new Set(
    unsentRecords(records).map((r) => `${r.listId}/${r.itemId}`),
  ).size;
  return {
    offline,
    unsent,
    sending: !offline && unsent > 0,
    failed: records.filter((r) => r.state === "failed" && !r.reverted).length,
    unreflected: records.filter((r) => r.state === "unreflected"),
    unknown: records.filter((r) => r.state === "unknown"),
  };
}
