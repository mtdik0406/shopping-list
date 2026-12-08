// 端末の Firestore の永続キャッシュ（IndexedDB）の中身。
import type { Page } from "@playwright/test";

/**
 * 永続キャッシュのどこかに text を含む値があるか。SDK の保存の形には頼らず、値を文字列にして探す。
 * キャッシュを消している最中に呼ぶと、開いた接続が消去を待たせるので、画面が落ち着いてから呼ぶ。
 */
export function cacheContains(page: Page, text: string): Promise<boolean> {
  return page.evaluate(async (text) => {
    const request = <T>(r: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        r.onsuccess = () => {
          resolve(r.result);
        };
        r.onerror = () => {
          reject(r.error ?? new Error("IndexedDB"));
        };
      });
    const names = (await indexedDB.databases())
      .map((database) => database.name ?? "")
      .filter((name) => name.startsWith("firestore/"));
    for (const name of names) {
      const db = await request(indexedDB.open(name));
      db.onversionchange = () => {
        db.close();
      };
      try {
        for (const store of Array.from(db.objectStoreNames)) {
          const values = await request(
            db.transaction(store).objectStore(store).getAll(),
          );
          if (JSON.stringify(values).includes(text)) return true;
        }
      } finally {
        db.close();
      }
    }
    return false;
  }, text);
}
