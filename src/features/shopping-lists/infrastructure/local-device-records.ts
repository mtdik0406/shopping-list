import type { DeviceRecords } from "../application/sync-records";
import type { ListId } from "../domain/list";
import type { SyncRecord } from "../domain/sync-record";
import type { UserUid } from "@/features/groups/domain/user-uid";

const PREFIX = "shopping-list:";
const recordsKey = (uid: UserUid) => `${PREFIX}sync-records:${uid}`;
const savedKey = (uid: UserUid) => `${PREFIX}saved-lists:${uid}`;

// 壊れた値・使えない localStorage では、記録がないものとして続ける。チェックは SDK の送信待ちに残る。
function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

// 容量の超過など。記録を残せなくても、チェックは SDK の送信待ちに残る。
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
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

/** 記録の量は少なく、同期で読み書きできるので localStorage に置く（ADR 0022）。 */
export function localDeviceRecords(): DeviceRecords {
  return {
    readRecords: (uid) => read<SyncRecord[]>(recordsKey(uid), []),
    writeRecords(uid, records) {
      return records.length === 0
        ? remove(recordsKey(uid))
        : write(recordsKey(uid), records);
    },
    readSavedLists: (uid) => new Set(read<ListId[]>(savedKey(uid), [])),
    addSavedList(uid, listId) {
      const saved = read<ListId[]>(savedKey(uid), []);
      if (!saved.includes(listId)) write(savedKey(uid), [...saved, listId]);
    },
    clear() {
      let keys: string[];
      try {
        keys = Object.keys(localStorage);
      } catch {
        return;
      }
      for (const key of keys) if (key.startsWith(PREFIX)) remove(key);
    },
    onChange(listener) {
      const handle = (event: StorageEvent) => {
        if (event.key === null || event.key.startsWith(PREFIX)) listener();
      };
      window.addEventListener("storage", handle);
      return () => {
        window.removeEventListener("storage", handle);
      };
    },
  };
}
