import { readonly, ref } from "vue";
import { OFFLINE_REASON } from "./connectivity";
import { appServices } from "./services";
import { useSessionStore } from "./session";
import type { GroupId } from "@/features/groups/domain/group-id";
import { deleteStore } from "@/features/stores/application/delete-store";
import {
  addStore,
  editStore,
  type StoreInput,
} from "@/features/stores/application/save-store";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import type { Result } from "@/shared/utils/result";

const REASONS: Readonly<Record<string, string>> = {
  "store-duplicate": "同じ名前の購入先があります",
  "store-not-found": "購入先が見つかりません",
  "store-in-use": "使用中のため削除できません",
  offline: OFFLINE_REASON,
};

/** 購入先の追加・編集・削除を呼び、結果をトーストで知らせる。成立しなければ undefined を返す。 */
export function useStoreActions(stores: () => readonly StoreOption[]) {
  const session = useSessionStore();
  const busy = ref(false);

  async function run<T>(
    operation: (
      groupId: GroupId,
    ) => Promise<Result<T, { readonly code: string }>>,
    messages: { readonly done: string; readonly failed: string },
  ): Promise<{ readonly value: T } | undefined> {
    if (busy.value || session.membership.type !== "member") return undefined;
    busy.value = true;
    try {
      const result = await operation(session.membership.groupId);
      if (result.ok) {
        showToast(messages.done);
        return { value: result.value };
      }
      showToast(REASONS[result.error.code] ?? messages.failed);
    } catch {
      showToast(messages.failed);
    } finally {
      busy.value = false;
    }
    return undefined;
  }

  const saved = { done: "保存しました", failed: "保存できませんでした" };
  return {
    /** 処理中は、シートのボタンを押せないようにする。 */
    busy: readonly(busy),
    add: (input: StoreInput) =>
      run(
        (groupId) => addStore(appServices().stores, groupId, stores(), input),
        saved,
      ),
    edit: (storeId: StoreId, input: StoreInput) =>
      run(
        (groupId) =>
          editStore(appServices().stores, groupId, stores(), storeId, input),
        saved,
      ),
    remove: (storeId: StoreId) =>
      run((groupId) => deleteStore(appServices().stores, groupId, storeId), {
        done: "削除しました",
        failed: "削除できませんでした",
      }),
  };
}
