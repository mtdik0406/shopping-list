import { readonly, ref } from "vue";
import { OFFLINE_REASON } from "./connectivity";
import { appServices } from "./services";
import { useSessionStore } from "./session";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { StapleEntry } from "@/features/staples/application/staple-repository";
import {
  addStaple,
  deleteStaple,
  editStaple,
  registerItemAsStaple,
  type StapleInput,
} from "@/features/staples/application/save-staple";
import type { StapleId } from "@/features/staples/domain/staple";
import type { StoreId } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import type { Result } from "@/shared/utils/result";

type Failure =
  | { readonly code: "staple-duplicate"; readonly name: string }
  | { readonly code: string };

function reasonOf(error: Failure): string | undefined {
  if (error.code === "staple-duplicate" && "name" in error)
    return `『${error.name}』と重複しています`;
  return {
    "store-not-found": "購入先が見つかりません",
    "staple-not-found": "定番が見つかりません",
    offline: OFFLINE_REASON,
  }[error.code];
}

/**
 * 定番の登録・編集・削除を呼び、結果をトーストで知らせる。成立しなければ undefined を返し、
 * 拒否されたときは理由を出す（RISK-08：拒否を成功として扱わない）。
 */
export function useStapleActions(staples: () => readonly StapleEntry[]) {
  const session = useSessionStore();
  const busy = ref(false);

  async function run<T>(
    operation: (groupId: GroupId) => Promise<Result<T, Failure>>,
    messages: { readonly done: string; readonly failed: string },
    onError?: (error: Failure) => boolean,
  ): Promise<{ readonly value: T } | undefined> {
    if (busy.value || session.membership.type !== "member") return undefined;
    busy.value = true;
    try {
      const result = await operation(session.membership.groupId);
      if (result.ok) {
        showToast(messages.done);
        return { value: result.value };
      }
      if (onError?.(result.error)) return undefined;
      showToast(reasonOf(result.error) ?? messages.failed);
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
    add: (input: StapleInput) =>
      run(
        (groupId) =>
          addStaple(appServices().staples, groupId, staples(), input),
        { ...saved, done: "定番に追加しました" },
      ),
    edit: (stapleId: StapleId, input: StapleInput) =>
      run(
        (groupId) =>
          editStaple(
            appServices().staples,
            groupId,
            staples(),
            stapleId,
            input,
          ),
        saved,
      ),
    remove: (stapleId: StapleId) =>
      run((groupId) => deleteStaple(appServices().staples, groupId, stapleId), {
        done: "削除しました",
        failed: "削除できませんでした",
      }),
    /**
     * リストの商品を定番に登録する（FR-036）。購入先がない異常データのときは onStoreMissing を呼ぶ
     * （ui.md S-14：登録先を選ばせる）。登録先を選ばせられなかった（選ばせたお店もない）と false を返せば、
     * ほかの失敗と同じく理由を出す。
     */
    registerItem: (
      storeId: StoreId,
      itemName: string,
      onStoreMissing: () => boolean,
    ) =>
      run(
        (groupId) =>
          registerItemAsStaple(
            appServices().staples,
            groupId,
            staples(),
            storeId,
            itemName,
          ),
        { done: "定番に登録しました", failed: "定番に登録できませんでした" },
        (error) => {
          return error.code === "store-not-found" && onStoreMissing();
        },
      ),
  };
}
