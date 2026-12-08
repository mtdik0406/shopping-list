import { clearIndexedDbPersistence, type Firestore } from "firebase/firestore";
import type { CacheClearing, DeviceCache } from "../application/membership";

// 端末の記録（shopping-list:）を消すときに一緒に消えないよう、別の接頭辞にする。
const PREFIX = "shopping-list-cache:";
const HOLDING = `${PREFIX}group-data`;
const CLEAR_REQUESTED = `${PREFIX}clear-requested`;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value = "1"): boolean {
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

/**
 * 永続キャッシュは、Firestore を使い始める前か terminate の後にしか消せない（公式の資料：clearIndexedDbPersistence）。
 * terminate の後は同じインスタンスを使えないので、頼みを localStorage に残して読み込み直し、次の起動で消す。
 */
export function firestoreDeviceCache(db: Firestore): DeviceCache {
  async function clear(): Promise<CacheClearing> {
    const requested = get(CLEAR_REQUESTED);
    if (requested === null) return { type: "not-requested" };
    // 壊れた値でも消すことは変わらない。数を伝えられないだけ。
    const lostChecks = Math.max(0, Number.parseInt(requested, 10) || 0);
    try {
      await clearIndexedDbPersistence(db);
    } catch {
      return { type: "failed", lostChecks };
    }
    remove(HOLDING);
    return remove(CLEAR_REQUESTED)
      ? { type: "cleared", lostChecks }
      : { type: "failed", lostChecks };
  }

  return {
    markHoldingGroupData: () => {
      set(HOLDING);
    },
    holdsGroupData: () => get(HOLDING) !== null,
    requestClear: (lostChecks) => set(CLEAR_REQUESTED, String(lostChecks)),
    clearIfRequested() {
      // 同時に読み込み直したほかのタブが、先に消して使い始めたキャッシュを消さないよう、順に確かめる。
      // 消すと、ほかのタブの Firestore は SDK が止める。
      const locks = "locks" in navigator ? navigator.locks : undefined;
      return locks ? locks.request(CLEAR_REQUESTED, clear) : clear();
    },
  };
}
