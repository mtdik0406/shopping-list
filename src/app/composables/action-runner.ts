import { readonly, ref } from "vue";
import { useSessionStore } from "../providers/session";
import type { GroupId } from "@/features/groups/domain/group-id";
import { clearError, showError } from "@/shared/components/error-notice";
import { showToast } from "@/shared/components/toast";
import type { Result } from "@/shared/utils/result";

interface Messages {
  readonly done: string;
  readonly failed: string;
}

/**
 * 所属中のグループで操作を1つずつ呼び、成功はトーストで、失敗は時間で消えない通知で知らせる。
 * 成立しなければ undefined を返し、拒否されたときは reasonOf の理由を添える（RISK-08：拒否を成功として扱わない）。
 */
export function useActionRunner<E extends { readonly code: string }>(
  reasonOf: (error: E) => string | undefined,
) {
  const session = useSessionStore();
  const busy = ref(false);

  /** onError が true を返した拒否は、呼び出し側が扱ったものとして知らせない。 */
  async function run<T>(
    operation: (groupId: GroupId) => Promise<Result<T, E>>,
    messages: Messages,
    onError?: (error: E) => boolean,
  ): Promise<{ readonly value: T } | undefined> {
    if (busy.value || session.membership.type !== "member") return undefined;
    busy.value = true;
    clearError();
    try {
      const result = await operation(session.membership.groupId);
      if (result.ok) {
        showToast(messages.done);
        return { value: result.value };
      }
      if (onError?.(result.error)) return undefined;
      showError(messages.failed, reasonOf(result.error));
    } catch {
      showError(messages.failed);
    } finally {
      busy.value = false;
    }
    return undefined;
  }

  return { busy: readonly(busy), run };
}
