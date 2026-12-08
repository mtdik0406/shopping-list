import { clearIndexedDbPersistence, type Firestore } from "firebase/firestore";
import type { DeviceCache } from "../application/membership";
import type { LaunchClearing } from "../domain/device-group-data";

// 端末の記録（shopping-list:）を消すときに一緒に消えないよう、別の接頭辞にする。
const PREFIX = "shopping-list-cache:";
const HOLDING = `${PREFIX}group-data`;
const CLEAR_REQUESTED = `${PREFIX}clear-requested`;
const LOST_CHECKS = `${PREFIX}lost-checks`;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function readCount(): number {
  const value = Number.parseInt(get(LOST_CHECKS) ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * 永続キャッシュは、Firestore を使い始める前か terminate の後にしか消せない（公式の資料：clearIndexedDbPersistence）。
 * terminate の後は同じインスタンスを使えないので、頼みを localStorage に残して読み込み直し、次の起動で消す。
 */
export function firestoreDeviceCache(db: Firestore): DeviceCache {
  async function clear(): Promise<LaunchClearing> {
    if (get(CLEAR_REQUESTED) === null) return "not-requested";
    try {
      await clearIndexedDbPersistence(db);
    } catch {
      return "failed";
    }
    // 印が残ると、次の起動でまた消そうとして読み込み直すので、外せなければ消せなかったものとして示す。
    if (!remove(HOLDING)) return "failed";
    // 頼みだけが残っても、次の起動で消し直すだけで、読み込み直しは起きない。
    remove(CLEAR_REQUESTED);
    return "cleared";
  }

  return {
    markHoldingGroupData: () => {
      // 書けなくても、端末の記録が残っていれば、所属がなくなったときに消す。
      set(HOLDING, "1");
    },
    holdsGroupData: () => get(HOLDING) !== null,
    requestClear: () => set(CLEAR_REQUESTED, "1"),
    clearIfRequested() {
      // 同時に読み込み直したほかのタブが、先に消して使い始めたキャッシュを消さないよう、順に確かめる。
      // 消すと、ほかのタブの Firestore は SDK が止める。
      const locks = "locks" in navigator ? navigator.locks : undefined;
      return locks ? locks.request(CLEAR_REQUESTED, clear) : clear();
    },
    addLostChecks(count) {
      // 書けなければ、S-35 で数を伝えられないだけで、キャッシュの消去は進める。
      if (count > 0) set(LOST_CHECKS, String(readCount() + count));
    },
    lostChecks: readCount,
    forgetLostChecks: () => {
      remove(LOST_CHECKS);
    },
  };
}
