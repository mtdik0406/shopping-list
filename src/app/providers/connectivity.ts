import { computed, readonly, ref } from "vue";

export const OFFLINE_REASON = "オフラインのため使えません";

const browserOffline = ref(!navigator.onLine);
// サーバーが一度応えた購読が、キャッシュだけの結果に変わった間は true。
const firestoreUnreachable = ref(false);

function update() {
  browserOffline.value = !navigator.onLine;
  // ブラウザがオンラインに戻ったら、購読が次に応えるまでは通じるものとする。
  if (!browserOffline.value) firestoreUnreachable.value = false;
}
window.addEventListener("online", update);
window.addEventListener("offline", update);

const offline = readonly(
  computed(() => browserOffline.value || firestoreUnreachable.value),
);

/** 購読の結果から分かった、サーバーに通じているか。 */
export function reportFirestoreReachable(reachable: boolean) {
  firestoreUnreachable.value = !reachable;
}

/**
 * オフラインの間は true。ブラウザの判定だけに頼らず、Firestore の購読の結果とあわせて決める（ui.md 6.1）。
 * どちらも通じないことを見逃す場合があるので、オンラインが要る操作は、試みて失敗したときにも同じ表示にする（ADR 0016）。
 */
export function useOffline() {
  return offline;
}
