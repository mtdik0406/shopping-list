import type { ShoppingListRepository } from "./shopping-list-repository";
import type { ListId } from "../domain/list";
import {
  type CheckResult,
  judgeRecorded,
  type SyncRecord,
} from "../domain/sync-record";
import type { UserUid } from "@/features/groups/domain/user-uid";

/**
 * 端末に残す、利用者ごとの記録。操作記録と、オフラインで開ける（保存済みの）リスト（FR-030、ADR 0016）。
 * ログアウトですべて消す。
 */
export interface DeviceRecords {
  readRecords(uid: UserUid): readonly SyncRecord[];
  /** 書けなければ false。 */
  writeRecords(uid: UserUid, records: readonly SyncRecord[]): boolean;
  readSavedLists(uid: UserUid): ReadonlySet<ListId>;
  addSavedList(uid: UserUid, listId: ListId): void;
  clear(): void;
  /** ほかのタブが書き換えたときに呼ぶ。 */
  onChange(listener: () => void): () => void;
}

/** このタブの起動と、開いているタブの起動。 */
export interface Launches {
  readonly id: string;
  live(): Promise<ReadonlySet<string>>;
}

/**
 * 前の起動の記録を、送信待ちがなくなった後にサーバーから読んで決める（ADR 0016「前の起動の記録」）。
 * 通じなければ決めず failed にし、次の照合に回す。
 */
export async function reconcileRecord(
  lists: ShoppingListRepository,
  record: SyncRecord,
): Promise<CheckResult> {
  try {
    return judgeRecorded(
      record.opId,
      await lists.readCheckResult(record.groupId, record.listId, record.itemId),
    );
  } catch {
    return { type: "failed" };
  }
}
