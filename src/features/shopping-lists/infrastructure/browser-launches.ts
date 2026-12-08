import type { Launches } from "../application/sync-records";

const PREFIX = "shopping-list:launch:";

/**
 * タブの起動ごとに Web Locks のロックを持ち、開いているタブをロックで知る。
 * ロックはタブを閉じる・読み込み直すと外れるので、時刻で生死を推し量らずに済む。
 */
export function browserLaunches(): Launches {
  const id = crypto.randomUUID();
  const own = new Set([id]);
  // Web Locks のない環境では、ほかのタブを知らない。そのタブの記録も前の起動の記録として扱う。
  const locks = "locks" in navigator ? navigator.locks : undefined;
  void locks?.request(PREFIX + id, () => new Promise<never>(() => undefined));
  return {
    id,
    async live() {
      if (locks === undefined) return own;
      try {
        const { held = [] } = await locks.query();
        const ids = held.flatMap(({ name }) =>
          name?.startsWith(PREFIX) === true ? [name.slice(PREFIX.length)] : [],
        );
        return new Set([id, ...ids]);
      } catch {
        return own;
      }
    },
  };
}
