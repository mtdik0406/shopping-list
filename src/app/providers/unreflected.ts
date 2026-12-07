import { computed, shallowRef } from "vue";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { UnreflectedCheck } from "@/features/shopping-lists/domain/unreflected";

// 相手の削除で一覧へ戻った後にも知らせるので、画面をまたいで持つ。
// 端末には保存しない。再読み込みの後の照合は同期状態の表示（#108）で扱う（ADR 0016）。
const records = shallowRef<
  readonly (UnreflectedCheck & { readonly viewerUid: UserUid })[]
>([]);

export function recordUnreflected(viewerUid: UserUid, check: UnreflectedCheck) {
  records.value = [...records.value, { ...check, viewerUid }];
}

/** 利用者が確認するまで消さない（ui.md 6.1「反映されていません」）。 */
export function useUnreflected(viewerUid: UserUid) {
  const checks = computed(() =>
    records.value.filter((r) => r.viewerUid === viewerUid),
  );
  function acknowledge(seen: readonly UnreflectedCheck[]) {
    records.value = records.value.filter((r) => !seen.includes(r));
  }
  return { checks, acknowledge };
}
