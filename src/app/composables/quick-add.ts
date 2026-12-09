import { type Ref, ref, watch } from "vue";
import { OFFLINE_REASON } from "../providers/connectivity";
import { useSentAdditions } from "./sent-additions";
import { appServices } from "../providers/services";
import type { ShoppingList, ShoppingListTarget } from "./shopping-list";
import {
  type AddedToList,
  addToList,
  undoAddToList,
} from "@/features/shopping-lists/application/add-item";
import { assigneeName } from "@/features/shopping-lists/components/assignee-name";
import {
  type AssigneeView,
  defaultAssignee,
  labelAssignee,
} from "@/features/shopping-lists/domain/assignee";
import type { ItemId } from "@/features/shopping-lists/domain/item";
import { DEFAULT_QUANTITY } from "@/features/shopping-lists/domain/quantity";
import {
  inView,
  itemToFlash,
} from "@/features/shopping-lists/domain/shopping-view";
import { showError } from "@/shared/components/error-notice";
import { nameTooLongMessage } from "@/shared/components/name-error";
import { showToast } from "@/shared/components/toast";
import { toNameKey } from "@/shared/domain/product-name";

/** 入力欄と定番の候補からの追加と、その取り消し（ui.md S-12）。 */
export function useQuickAdd(
  { groupId, viewerUid, listId }: ShoppingListTarget,
  {
    state,
    items,
    members,
    memberUids,
    whileShown,
  }: Pick<
    ShoppingList,
    "state" | "items" | "members" | "memberUids" | "whileShown"
  >,
  assigneeView: Readonly<Ref<AssigneeView>>,
  offline: Readonly<Ref<boolean>>,
) {
  const services = appServices();
  const sentAdditions = useSentAdditions(items);
  const quickText = ref("");
  const addError = ref<string | undefined>();
  const flash = ref<{ itemId: ItemId; seq: number } | undefined>();
  // 送信中の追加の名前（正規化後）。確定するまで入力欄を空にしないので、同じ名前を続けて送ると合算してしまう。
  const adding = new Set<string>();

  watch(listId, () => {
    quickText.value = "";
    addError.value = undefined;
    flash.value = undefined;
  });
  // オフラインの理由は今の状態を示すので、つながったら残さない。
  watch(offline, (now) => {
    if (!now && addError.value === OFFLINE_REASON) addError.value = undefined;
  });

  function addedMessage({ outcome }: AddedToList): string {
    if (outcome.type === "added") return `${outcome.name} を追加`;
    if (outcome.type === "already-applied") return "追加しました";
    const merged = `${outcome.name} ×${String(outcome.quantity)}（合算）`;
    // 合算した行が今の担当の表示に出ないときだけ、担当を付ける（ui.md S-12）。
    if (inView(outcome, assigneeView.value)) return merged;
    const name = assigneeName(
      labelAssignee(outcome.assigneeUid, viewerUid, members.value ?? []),
    );
    return `${merged}（担当 ${name}）`;
  }

  async function add(name: string, quantity: number | null) {
    const key = toNameKey(name);
    if (adding.has(key) || state.value.type !== "ready") return;
    adding.add(key);
    const submitted = quickText.value;
    const shown = whileShown();
    const assigneeUid = defaultAssignee(assigneeView.value, viewerUid);
    let result;
    try {
      result = await sentAdditions.track(
        name,
        addToList(
          services.lists,
          { groupId, listId: listId.value, viewerUid },
          state.value.list,
          {
            name,
            quantity: quantity ?? DEFAULT_QUANTITY,
            assigneeUid,
          },
          memberUids.value,
        ),
      );
    } catch {
      if (shown()) addError.value = "追加できませんでした";
      return;
    } finally {
      adding.delete(key);
    }
    // 待つ間に画面を離れた・別のリストに移ったら、結果を画面に出さない。
    if (!shown()) return;
    if (!result.ok) {
      const { error } = result;
      if (error.code === "name-too-long")
        addError.value = nameTooLongMessage(error);
      else if (error.code === "total-exceeds-max")
        addError.value = `合計${String(error.total)}：${String(error.max)}を超えます`;
      else if (error.code === "offline") addError.value = OFFLINE_REASON;
      // 空の名前は入力欄が送らせないので、届いても知らせない。
      else if (error.code !== "name-empty")
        addError.value = "追加できませんでした";
      return;
    }
    addError.value = undefined;
    if (quickText.value === submitted) quickText.value = "";
    const added = result.value;
    const flashed = itemToFlash(added.outcome, assigneeUid, assigneeView.value);
    if (flashed !== undefined)
      flash.value = { itemId: flashed, seq: (flash.value?.seq ?? 0) + 1 };
    showToast(
      addedMessage(added),
      added.outcome.type === "already-applied"
        ? undefined
        : { label: "取り消す", run: () => void undo(added, name, shown) },
    );
  }

  async function undo(added: AddedToList, name: string, shown: () => boolean) {
    // 追加の失敗と同じく入力欄の上に出す。待つ間に画面を離れたら、離れた先に出す。
    const fail = (message: string) => {
      if (shown()) addError.value = message;
      else showError(message, undefined, { focus: false });
    };
    // 取り消しはオンラインの間だけ（ui.md S-12）。押せない理由として出す。
    if (offline.value) {
      showToast(OFFLINE_REASON);
      return;
    }
    try {
      const result = await undoAddToList(services.lists, added);
      if (result.ok) {
        sentAdditions.forget(name);
        if (shown()) addError.value = undefined;
        showToast("取り消しました");
        return;
      }
      const reason = {
        "changed-by-other": "相手が変更したため取り消せませんでした",
        "changed-by-self": "後から変更したため取り消せませんでした",
        "item-not-found": "商品がないため取り消せませんでした",
        offline: OFFLINE_REASON,
        "list-not-active": undefined,
      }[result.error.code];
      if (reason !== undefined) {
        fail(reason);
        return;
      }
    } catch {
      // 下で知らせる。
    }
    fail("取り消せませんでした");
  }

  return {
    quickText,
    addError,
    flash,
    sentKeys: sentAdditions.keys,
    add,
  };
}
