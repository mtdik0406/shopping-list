import { useActionRunner } from "./action-runner";
import { OFFLINE_REASON } from "../providers/connectivity";
import { appServices } from "../providers/services";
import { deleteStore } from "@/features/stores/application/delete-store";
import {
  addStore,
  editStore,
  type StoreInput,
} from "@/features/stores/application/save-store";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";

const REASONS: Readonly<Record<string, string>> = {
  "store-duplicate": "同じ名前の購入先があります",
  "store-not-found": "購入先が見つかりません",
  "store-in-use": "使用中のため削除できません",
  offline: OFFLINE_REASON,
};

/** 購入先の追加・編集・削除を呼び、結果を知らせる（action-runner）。成立しなければ undefined を返す。 */
export function useStoreActions(stores: () => readonly StoreOption[]) {
  const { busy, run } = useActionRunner<{ readonly code: string }>(
    (error) => REASONS[error.code],
  );

  const saved = { done: "保存しました", failed: "保存できませんでした" };
  return {
    /** 処理中は、シートのボタンを押せないようにする。 */
    busy,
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
