import { computed, type Ref, ref, shallowRef, watch } from "vue";
import { OFFLINE_REASON } from "../providers/connectivity";
import { appServices } from "../providers/services";
import type { ShoppingList, ShoppingListTarget } from "./shopping-list";
import { useStapleActions } from "./staple-actions";
import { measureCheck } from "../providers/render-timing";
import { trackCheck } from "../providers/sync-checks";
import {
  deleteListItem,
  editListItem,
} from "@/features/shopping-lists/application/edit-item";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import {
  isSameItem,
  type ItemChanges,
  type ItemId,
  type ItemIdentity,
  type ListItem,
} from "@/features/shopping-lists/domain/item";
import type {
  ActiveList,
  ClosedList,
} from "@/features/shopping-lists/domain/list";
import type { StoreId } from "@/features/stores/domain/store";
import { clearError, showError } from "@/shared/components/error-notice";
import { duplicateNameMessage } from "@/shared/components/name-error";
import { showToast } from "@/shared/components/toast";

const SAVE_FAILED = "保存できませんでした";
const DELETE_FAILED = "削除できませんでした";

/** 商品の購入チェック、編集のシート（編集・削除・定番への登録）と、登録先を選ぶシート（ui.md S-14）。 */
export function useItemActions(
  { groupId, viewerUid, listId }: ShoppingListTarget,
  shoppingList: ShoppingList,
  offline: Readonly<Ref<boolean>>,
) {
  const services = appServices();
  const { state, staples, readyList, activeList, memberUids } = shoppingList;
  const editingId = ref<ItemId | undefined>();
  const editOpen = ref(false);
  let saving = false;
  // 商品のシートを開くたびに進める。定番への登録を待つ間に、別の商品のシートを開いたことを見分ける。
  let itemSheetSeq = 0;
  const target = () => ({ groupId, listId: listId.value, viewerUid });

  watch(activeList, (list) => {
    if (!list) editOpen.value = false;
  });

  function toggle(item: ListItem) {
    if (state.value.type !== "ready") return;
    const result = togglePurchased(
      services.lists,
      target(),
      state.value.list,
      item,
    );
    // 終了済みのリストの行は押せないので、拒否は知らせない。
    if (!result.ok) return;
    if (__DEV_TIMING__)
      measureCheck(listId.value, item.id, !item.purchased, state);
    // 所属がないための拒否は、帯ではなく S-35 で伝える（ui.md 6.1）。
    void trackCheck(
      {
        opId: result.value.opId,
        groupId,
        listId: listId.value,
        itemId: item.id,
        listName: state.value.list.name,
        itemName: item.name,
        purchased: !item.purchased,
        before: item.purchased,
      },
      result.value.outcome,
    );
  }

  const editingItem = computed(() =>
    state.value.type === "ready"
      ? state.value.items.find((item) => item.id === editingId.value)
      : undefined,
  );
  // 相手が削除・名称変更した商品の編集は続けられないので閉じる。
  watch(editingItem, (item) => {
    if (!item) editOpen.value = false;
  });

  function openItem(item: ListItem) {
    itemSheetSeq++;
    editingId.value = item.id;
    editOpen.value = true;
  }

  async function saveItem(changes: ItemChanges, openedItem: ItemIdentity) {
    const item = editingItem.value;
    if (saving || state.value.type !== "ready" || !item) return;
    saving = true;
    clearError();
    try {
      const result = await editListItem(
        services.lists,
        target(),
        state.value.list,
        state.value.items,
        item,
        openedItem,
        changes,
        memberUids.value,
      );
      if (result.ok) {
        editOpen.value = false;
        showToast("保存しました");
        return;
      }
      if (result.error.code === "item-duplicate") {
        showError(SAVE_FAILED, duplicateNameMessage(result.error.name));
        return;
      }
      if (result.error.code === "offline") {
        showError(SAVE_FAILED, OFFLINE_REASON);
        return;
      }
      if (result.error.code === "item-replaced") {
        showError("商品が削除・追加し直されたため保存できませんでした");
        return;
      }
    } catch {
      // 下で知らせる。
    } finally {
      saving = false;
    }
    showError(SAVE_FAILED);
  }

  // 削除のトランザクションは往復に時間がかかるので、確定を待たずに行を隠し、失敗したら戻す。
  // 成功した後も、購読から消えるまで隠し続ける。同じ名前で追加し直された商品は、別の商品として出す。
  const deleting = shallowRef<readonly ItemIdentity[]>([]);
  const isDeleting = (item: ItemIdentity) =>
    deleting.value.some((d) => isSameItem(d, item));
  function stopDeleting(item: ItemIdentity) {
    deleting.value = deleting.value.filter((d) => d !== item);
  }
  watch(state, (current) => {
    if (current.type !== "ready") return;
    for (const d of deleting.value)
      if (!current.items.some((item) => isSameItem(d, item))) stopDeleting(d);
  });
  const shownState = computed(() => {
    const current = state.value;
    if (current.type !== "ready" || deleting.value.length === 0) return current;
    return {
      ...current,
      items: current.items.filter((item) => !isDeleting(item)),
    };
  });

  async function deleteItem(confirmed: ItemIdentity) {
    // 保存を待つ間は、保存で商品が移るかもしれないので消さない。
    if (saving || state.value.type !== "ready" || isDeleting(confirmed)) return;
    clearError();
    deleting.value = [...deleting.value, confirmed];
    editOpen.value = false;
    const message = await deleteFailure(state.value.list, confirmed);
    if (message === undefined) {
      showToast("削除しました");
      return;
    }
    stopDeleting(confirmed);
    // シートはもう閉じていて、利用者は次の操作を始めているかもしれないので、画面に出し、焦点は移さない。
    const [title, description] = message;
    showError(title, description, { focus: false, layer: 0 });
  }

  async function deleteFailure(
    list: ActiveList | ClosedList,
    confirmed: ItemIdentity,
  ): Promise<[string, string?] | undefined> {
    try {
      const result = await deleteListItem(
        services.lists,
        target(),
        list,
        confirmed,
      );
      if (result.ok) return undefined;
      if (result.error.code === "item-replaced")
        return ["商品が削除・追加し直されたため削除できませんでした"];
      if (result.error.code === "offline")
        return [DELETE_FAILED, OFFLINE_REASON];
    } catch {
      // 下で知らせる。
    }
    return [DELETE_FAILED];
  }

  const stapleActions = useStapleActions(() => staples.value);
  const registerUnavailableReason = computed(() => {
    if (offline.value) return OFFLINE_REASON;
    return stapleActions.busy.value ? "処理中です" : undefined;
  });
  // リストの購入先がない異常データのときに、登録先を選ばせる商品の名前（FR-036、ui.md S-14）。
  const choosingStoreFor = ref<string | undefined>();

  /**
   * 商品の今の名前を、リストが今参照している購入先の定番に登録する（FR-036）。
   * 購入先がないかは、キャッシュの一覧ではなく、登録のトランザクションで読んだ結果で決める。
   */
  function registerStaple() {
    const item = editingItem.value;
    const list = readyList.value;
    if (item && list) void register(list.storeId, item.name);
  }

  async function register(storeId: StoreId, name: string) {
    const shown = shoppingList.whileShown();
    const sheet = itemSheetSeq;
    // 待つ間に画面を離れた・別のリストや商品のシートに移ったら、結果をシートに反映しない。
    const current = () => shown() && sheet === itemSheetSeq;
    const done = await stapleActions.registerItem(storeId, name, () => {
      // 選ばせたお店も見つからなかったときと、もう別の画面のときは、理由を知らせる。
      if (choosingStoreFor.value !== undefined || !current()) return false;
      choosingStoreFor.value = name;
      return true;
    });
    if (!done || !current()) return;
    editOpen.value = false;
    choosingStoreFor.value = undefined;
  }

  function registerToChosenStore(storeId: StoreId) {
    if (choosingStoreFor.value !== undefined)
      void register(storeId, choosingStoreFor.value);
  }

  function closeStoreChoice(open: boolean) {
    if (!open) choosingStoreFor.value = undefined;
  }

  return {
    shownState,
    editingItem,
    editOpen,
    registerUnavailableReason,
    choosingStoreFor,
    toggle,
    openItem,
    saveItem,
    deleteItem,
    registerStaple,
    registerToChosenStore,
    closeStoreChoice,
  };
}
