import { computed, type Ref, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { OFFLINE_REASON } from "../providers/connectivity";
import { appServices } from "../providers/services";
import type { ShoppingList, ShoppingListTarget } from "./shopping-list";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { closeList } from "@/features/shopping-lists/application/close-list";
import { deleteList } from "@/features/shopping-lists/application/delete-list";
import type { CloseListError } from "@/features/shopping-lists/application/shopping-list-repository";
import { carryOverCandidates } from "@/features/shopping-lists/domain/carry-over";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  listProgress,
} from "@/features/shopping-lists/domain/list";
import type { StoreId } from "@/features/stores/domain/store";
import { clearError, showError } from "@/shared/components/error-notice";
import {
  currentToast,
  dismissToast,
  showToast,
} from "@/shared/components/toast";

const DELETE_FAILED = "リストを削除できませんでした";
const CHANGE_STORE_FAILED = "購入先を変更できませんでした";

/** 履歴から開いたリストは、履歴のタブへ戻す（ui.md S-10）。 */
function listsRoute(list: ActiveList | ClosedList | undefined) {
  return list && !acceptsChanges(list)
    ? { name: "lists", query: { tab: "closed" } }
    : { name: "lists" };
}

/** 購入先の変更・終了が拒否された理由（ui.md 6.3）。購入先の変更の拒否は、終了の拒否の一部。 */
function rejectedReason(error: CloseListError): string {
  switch (error.code) {
    case "list-not-active":
      return "このリストは終了しました";
    case "store-not-found":
      return "購入先が見つかりません";
    case "offline":
      return OFFLINE_REASON;
  }
}

/** リストの操作（購入先の変更・引き継ぎ・終了・削除）と、相手の終了・削除の知らせ。 */
export function useListActions(
  { groupId, listId }: ShoppingListTarget,
  shoppingList: ShoppingList,
  offline: Readonly<Ref<boolean>>,
) {
  const router = useRouter();
  const services = appServices();
  const { opened, items, openedList, readyList, activeList, partnerName } =
    shoppingList;
  const actionsOpen = ref(false);
  const changeStoreOpen = ref(false);
  const confirmingFinish = ref(false);
  const confirmingDelete = ref(false);
  // 終えた直後の表示（ui.md S-12）。閉じると一覧へ戻る（F6）。
  const finished = ref<{ purchased: number; remaining: number } | undefined>();
  let savingStore = false;
  let endingList = false;
  // 自分の終了・削除を、相手の操作として知らせないため。
  let ownClose = false;
  let ownDelete = false;

  watch(activeList, (list) => {
    if (list) return;
    changeStoreOpen.value = false;
    confirmingFinish.value = false;
  });
  watch(readyList, (list) => {
    if (list) return;
    actionsOpen.value = false;
    confirmingDelete.value = false;
  });

  // オンライン中に相手が終了・削除したら、閲覧のみにする・一覧へ戻す（ui.md 6.1）。
  watch(opened, (next, previous) => {
    // 購読し直すと undefined になる。前の購読での自分の終了・削除を持ち越さない。
    if (next === undefined) {
      ownClose = false;
      ownDelete = false;
      return;
    }
    if (previous?.type !== "found") return;
    if (next.type === "missing") {
      if (ownDelete) return;
      showToast("このリストは削除されました");
      void router.push(listsRoute(previous.list));
      return;
    }
    const closedElsewhere =
      acceptsChanges(previous.list) && !acceptsChanges(next.list) && !ownClose;
    if (closedElsewhere) showToast("このリストは終了しました");
  });

  const finishMessage = computed(() => {
    const listName: string = readyList.value?.name ?? "";
    const partner =
      partnerName.value === undefined
        ? ""
        : `${partnerName.value}の未送信のチェックも反映されません。`;
    return `『${listName}』は履歴に移り、変更できなくなります。${partner}`;
  });

  const deleteMessage = computed(() => {
    const count = items.value?.length ?? 0;
    return [
      count > 0 ? `商品${String(count)}品も消えます。` : "",
      partnerName.value === undefined
        ? ""
        : `${partnerName.value}の画面からも消えます。`,
      "元に戻せません。",
    ].join("");
  });

  function back() {
    void router.push(listsRoute(openedList.value));
  }

  function askFinish() {
    actionsOpen.value = false;
    if (offline.value) {
      showToast(OFFLINE_REASON);
      return;
    }
    confirmingFinish.value = true;
  }

  async function finish() {
    const list = readyList.value;
    if (endingList || !list) return;
    endingList = true;
    clearError();
    ownClose = true;
    const shown = shoppingList.whileShown();
    let reason: string | undefined;
    try {
      const result = await closeList(
        services.lists,
        groupId,
        listId.value,
        list,
      );
      if (!shown()) return;
      if (result.ok) {
        // 終えたリストへの追加は取り消せないので、取り消しのトーストを残さない。
        if (currentToast.value) dismissToast(currentToast.value.id);
        const { purchased, remaining } = listProgress(items.value ?? []);
        finished.value = { purchased, remaining };
        return;
      }
      ownClose = false;
      reason = rejectedReason(result.error);
    } catch {
      if (!shown()) return;
      ownClose = false;
    } finally {
      endingList = false;
    }
    showError("買い物を終えられませんでした", reason);
  }

  function closeSummary(open: boolean) {
    if (open || !finished.value) return;
    finished.value = undefined;
    void router.push({ name: "lists" });
  }

  function carryOverRemaining() {
    finished.value = undefined;
    void router.push({ name: "carry-over", params: { listId: listId.value } });
  }

  function openCarryOver() {
    actionsOpen.value = false;
    if (carryOverCandidates(items.value ?? []).length === 0) {
      showToast("未購入の商品がありません");
      return;
    }
    void router.push({ name: "carry-over", params: { listId: listId.value } });
  }

  function askDelete() {
    actionsOpen.value = false;
    if (offline.value) {
      showToast(OFFLINE_REASON);
      return;
    }
    confirmingDelete.value = true;
  }

  async function remove() {
    const list = readyList.value;
    if (endingList || !list) return;
    endingList = true;
    clearError();
    ownDelete = true;
    const shown = shoppingList.whileShown();
    try {
      const result = await deleteList(services.lists, groupId, listId.value);
      if (!shown()) return;
      if (result.ok) {
        showToast("リストを削除しました");
        void router.push(listsRoute(list));
        return;
      }
      ownDelete = false;
      showError(DELETE_FAILED, OFFLINE_REASON);
      return;
    } catch {
      if (!shown()) return;
      ownDelete = false;
    } finally {
      endingList = false;
    }
    showError(DELETE_FAILED);
  }

  function openChangeStore() {
    actionsOpen.value = false;
    if (offline.value) {
      showToast(OFFLINE_REASON);
      return;
    }
    changeStoreOpen.value = true;
  }

  async function changeStore(storeId: StoreId) {
    if (savingStore) return;
    // オフラインのトランザクションは、通信の不調として諦めるまで長く待つ。
    if (offline.value) {
      showError(CHANGE_STORE_FAILED, OFFLINE_REASON);
      return;
    }
    savingStore = true;
    clearError();
    let reason: string | undefined;
    try {
      const result = await changeListStore(
        services.lists,
        groupId,
        listId.value,
        storeId,
      );
      if (result.ok) {
        changeStoreOpen.value = false;
        showToast("購入先を変更しました");
        return;
      }
      reason = rejectedReason(result.error);
    } catch {
      // 下で知らせる。
    } finally {
      savingStore = false;
    }
    showError(CHANGE_STORE_FAILED, reason);
  }

  return {
    actionsOpen,
    changeStoreOpen,
    confirmingFinish,
    confirmingDelete,
    finished,
    finishMessage,
    deleteMessage,
    back,
    askFinish,
    finish,
    closeSummary,
    carryOverRemaining,
    openCarryOver,
    askDelete,
    remove,
    openChangeStore,
    changeStore,
  };
}
