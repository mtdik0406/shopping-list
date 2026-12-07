import { onBeforeUnmount, readonly, ref } from "vue";

export const OFFLINE_REASON = "オフラインのため使えません";

/**
 * ブラウザがオフラインと判定している間は true。オンラインと判定していても通じないことがあるので、
 * オンラインが要る操作は、試みて失敗したときにも同じ表示にする（ui.md 6.1、ADR 0016）。
 */
export function useOffline() {
  const offline = ref(!navigator.onLine);
  const update = () => {
    offline.value = !navigator.onLine;
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  onBeforeUnmount(() => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  });
  return readonly(offline);
}
