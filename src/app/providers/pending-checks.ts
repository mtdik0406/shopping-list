import { readonly, ref } from "vue";

const count = ref(0);

/**
 * サーバーが確定していない購入チェックの数。ログアウトの警告に使う（ui.md S-36）。
 * 永続キャッシュを使っていないので、送信待ちはこの起動の中だけにある。
 */
export const pendingCheckCount = readonly(count);

export function trackPendingCheck(write: Promise<void>): Promise<void> {
  count.value++;
  return write.finally(() => {
    count.value--;
  });
}
