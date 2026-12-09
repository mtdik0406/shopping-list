import { computed, readonly, ref } from "vue";

export const OFFLINE_REASON = "オフラインのため使えません";

// 商品を削除するトランザクションが確定した直後にも、購読はキャッシュだけの結果を、サーバーが次に応えるまで返す。
// その間（購読の往復1回）をオフラインと見せないため、キャッシュだけの結果が次の時間続いたときだけ、通じないとする。
const UNREACHABLE_AFTER_MS = 3_000;

const browserOffline = ref(!navigator.onLine);
// サーバーが一度応えた購読が、キャッシュだけの結果に変わり、それが猶予の間続いたら true。
const serverUnreachable = ref(false);
let unreachableTimer: ReturnType<typeof setTimeout> | undefined;

function markReachable() {
  clearTimeout(unreachableTimer);
  unreachableTimer = undefined;
  serverUnreachable.value = false;
}

function update() {
  browserOffline.value = !navigator.onLine;
  // ブラウザがオンラインに戻ったら、購読が次に応えるまでは通じるものとする。
  if (!browserOffline.value) markReachable();
}
window.addEventListener("online", update);
window.addEventListener("offline", update);

const offline = readonly(
  computed(() => browserOffline.value || serverUnreachable.value),
);

/** 購読の結果から分かった、サーバーに通じているか。 */
export function reportServerReachable(reachable: boolean) {
  if (reachable) {
    markReachable();
    return;
  }
  // キャッシュだけの結果は続けて届くので、最初の結果から数える。
  unreachableTimer ??= setTimeout(() => {
    serverUnreachable.value = true;
  }, UNREACHABLE_AFTER_MS);
}

/**
 * オフラインの間は true。ブラウザの判定だけに頼らず、購読から分かったサーバーに通じているかとあわせて決める（ui.md 6.1）。
 * どちらも通じないことを見逃す場合があるので、オンラインが要る操作は、試みて失敗したときにも同じ表示にする（ADR 0016）。
 */
export function useOffline() {
  return offline;
}
