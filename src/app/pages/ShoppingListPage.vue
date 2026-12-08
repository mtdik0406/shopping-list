<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import {
  type AddedToList,
  addToList,
  undoAddToList,
} from "@/features/shopping-lists/application/add-item";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { closeList } from "@/features/shopping-lists/application/close-list";
import { deleteList } from "@/features/shopping-lists/application/delete-list";
import {
  deleteListItem,
  editListItem,
} from "@/features/shopping-lists/application/edit-item";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import FinishSummary from "@/features/shopping-lists/components/FinishSummary.vue";
import ItemEditSheet from "@/features/shopping-lists/components/ItemEditSheet.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import QuickAddBar from "@/features/shopping-lists/components/QuickAddBar.vue";
import StapleStoreSheet from "@/features/shopping-lists/components/StapleStoreSheet.vue";
import ShoppingScreen, {
  type ScreenState,
} from "@/features/shopping-lists/components/ShoppingScreen.vue";
import SyncStatus from "@/features/shopping-lists/components/SyncStatus.vue";
import { assigneeName } from "@/features/shopping-lists/components/assignee-name";
import {
  defaultAssignee,
  labelAssignee,
} from "@/features/shopping-lists/domain/assignee";
import type {
  ItemChanges,
  ItemId,
  ItemIdentity,
  ListItem,
} from "@/features/shopping-lists/domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  type ListId,
  listProgress,
} from "@/features/shopping-lists/domain/list";
import { carryOverCandidates } from "@/features/shopping-lists/domain/carry-over";
import { DEFAULT_QUANTITY } from "@/features/shopping-lists/domain/quantity";
import {
  showsItems,
  waitingState,
} from "@/features/shopping-lists/domain/saved-list";
import {
  inView,
  partnerOf,
  resolveViewKey,
  toAssigneeView,
  type ViewKey,
} from "@/features/shopping-lists/domain/shopping-view";
import type { StapleEntry } from "@/features/staples/application/staple-repository";
import { toNameKey } from "@/shared/domain/product-name";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import {
  duplicateNameMessage,
  nameTooLongMessage,
} from "@/shared/components/name-error";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import {
  currentToast,
  dismissToast,
  showToast,
} from "@/shared/components/toast";
import {
  calendarDateOf,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import {
  OFFLINE_REASON,
  reportFirestoreReachable,
  useOffline,
} from "../providers/connectivity";
import { isSavedList, markSavedList } from "../providers/prefetch";
import { useRemovalCheck } from "../providers/removal";
import { useSentAdditions } from "../providers/sent-additions";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useStapleActions } from "../providers/staple-actions";
import {
  acknowledgeChecks,
  retryChecks,
  startSyncChecks,
  syncState,
  trackCheck,
  unsentItems,
} from "../providers/sync-checks";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const services = appServices();

// ルートガードが所属中の利用者だけを通す。
if (session.auth.type !== "signed-in" || session.membership.type !== "member")
  throw new Error("所属していない利用者が買い物画面を開いた");
const viewerUid: UserUid = session.auth.user.uid;
const groupId: GroupId = session.membership.groupId;

const listId = computed(() => String(route.params.listId) as ListId);
const attempt = ref(0);
const failed = ref(false);
const opened = ref<OpenedList | undefined>();
const items = ref<readonly ListItem[] | undefined>();
// 呼び名が届く前に表示すると、担当がすべて以前のメンバーになるので、届くまで読み込み中にする。
const members = ref<readonly Member[] | undefined>();
const stores = ref<readonly StoreOption[]>([]);
const staples = ref<readonly StapleEntry[]>([]);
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
// 終了・削除を待つ間に画面を離れた・別のリストに移ったら、結果を画面に出さない。
let epoch = 0;
onBeforeUnmount(() => {
  epoch++;
  // 通じているかは、この画面の購読で決めていた。ほかの画面はブラウザの判定と、試みた結果で決める。
  reportFirestoreReachable(true);
});
startSyncChecks(viewerUid);

const offline = useOffline();
const unavailableReason = computed(() =>
  offline.value ? OFFLINE_REASON : undefined,
);
const unsentIds = computed(() => unsentItems(listId.value));
const sentAdditions = useSentAdditions(items);
const quickText = ref("");
const addError = ref<string | undefined>();
const flash = ref<{ itemId: ItemId; seq: number } | undefined>();
const editingId = ref<ItemId | undefined>();
const editOpen = ref(false);
let saving = false;
// 商品のシートを開くたびに進める。定番への登録を待つ間に、別の商品のシートを開いたことを見分ける。
let itemSheetSeq = 0;
// 送信中の追加の名前（正規化後）。確定するまで入力欄を空にしないので、同じ名前を続けて送ると合算してしまう。
const adding = new Set<string>();

const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
  failed.value = true;
});

watch(
  [listId, attempt],
  ([id], _, onCleanup) => {
    epoch++;
    failed.value = false;
    ownClose = false;
    ownDelete = false;
    opened.value = undefined;
    items.value = undefined;
    members.value = undefined;
    const unsubscribes = [
      services.lists.observeList(groupId, id, {
        next: (value) => (opened.value = value),
        error: (error) => void fail(error),
      }),
      services.lists.observeCachedItems(groupId, id, {
        next: ({ items: value, answered, fromCache }) => {
          if (answered) {
            reportFirestoreReachable(!fromCache);
            markSavedList(viewerUid, id);
          }
          if (showsItems(answered, isSavedList(viewerUid, id)))
            items.value = value;
        },
        error: (error) => void fail(error),
      }),
      services.members.observeMemberUids(groupId, {
        next: (uids) => void checkMembers(uids),
        error: (error) => void fail(error),
      }),
      services.members.observeMembers(groupId, {
        next: (value) => (members.value = value),
        error: (error) => void fail(error),
      }),
      services.stores.observeAll(groupId, {
        next: (value) => (stores.value = value),
        error: (error) => void fail(error),
      }),
    ];
    onCleanup(() => {
      unsubscribes.forEach((unsubscribe) => {
        unsubscribe();
      });
    });
  },
  { immediate: true },
);

// 候補はリストの今の購入先の定番（FR-015）。購入先を変えたら読み直す。
watch(
  () => (opened.value?.type === "found" ? opened.value.list.storeId : null),
  (storeId, _, onCleanup) => {
    staples.value = [];
    if (storeId === null) return;
    // 候補が読めなくても、入力欄からは追加できるので、画面は止めない。
    const unsubscribe = services.staples.observeByStore(groupId, storeId, {
      next: (value) => (staples.value = value),
      error: () => (staples.value = []),
    });
    onCleanup(unsubscribe);
  },
  { immediate: true },
);

// 購入先がなければ null（FR-036 の異常データ）。
const store = computed(() => {
  if (opened.value?.type !== "found") return null;
  const { storeId } = opened.value.list;
  return stores.value.find((s) => s.id === storeId) ?? null;
});

const state = computed((): ScreenState => {
  if (failed.value) return { type: "failed" };
  if (opened.value?.type === "missing") return { type: "missing" };
  if (
    opened.value?.type !== "found" ||
    items.value === undefined ||
    members.value === undefined
  )
    return {
      type: waitingState(offline.value, isSavedList(viewerUid, listId.value)),
    };
  const { list, closedAt } = opened.value;
  return {
    type: "ready",
    list,
    closedOn:
      closedAt === null ? null : formatCalendarDate(calendarDateOf(closedAt)),
    items: items.value,
  };
});

// 商品より先に届くので、戻る先は商品を待たずに決める。
const openedList = computed(() =>
  opened.value?.type === "found" ? opened.value.list : undefined,
);
const readyList = computed(() =>
  state.value.type === "ready" ? state.value.list : undefined,
);
const activeList = computed(() =>
  readyList.value && acceptsChanges(readyList.value)
    ? readyList.value
    : undefined,
);
watch(activeList, (list) => {
  if (list) return;
  changeStoreOpen.value = false;
  confirmingFinish.value = false;
  editOpen.value = false;
});
watch(readyList, (list) => {
  if (list) return;
  actionsOpen.value = false;
  confirmingDelete.value = false;
});

// オンライン中に相手が終了・削除したら、閲覧のみにする・一覧へ戻す（ui.md 6.1）。
watch(opened, (next, previous) => {
  if (previous?.type !== "found" || next === undefined) return;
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

/** 履歴から開いたリストは、履歴のタブへ戻す（ui.md S-10）。 */
function listsRoute(list: ActiveList | ClosedList | undefined) {
  return list && !acceptsChanges(list)
    ? { name: "lists", query: { tab: "closed" } }
    : { name: "lists" };
}

const memberUids = computed(() => (members.value ?? []).map((m) => m.uid));
const partnerUid = computed(() => partnerOf(memberUids.value, viewerUid));
const partnerName = computed(
  () => members.value?.find((m) => m.uid === partnerUid.value)?.nickname,
);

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

const viewKey = computed(() =>
  resolveViewKey(route.query.who, partnerUid.value),
);

const assigneeView = computed(() =>
  toAssigneeView(viewKey.value, viewerUid, partnerUid.value),
);

function select(key: ViewKey) {
  void router.replace({ query: { ...route.query, who: key } });
}

function toggle(item: ListItem) {
  if (state.value.type !== "ready") return;
  const result = togglePurchased(
    services.lists,
    { groupId, listId: listId.value, viewerUid },
    state.value.list,
    item,
  );
  if (!result.ok) return;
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
  ownClose = true;
  const mine = epoch;
  let message = "買い物を終えられませんでした";
  try {
    const result = await closeList(services.lists, groupId, listId.value, list);
    if (mine !== epoch) return;
    if (result.ok) {
      // 終えたリストへの追加は取り消せないので、取り消しのトーストを残さない。
      if (currentToast.value) dismissToast(currentToast.value.id);
      const { purchased, remaining } = listProgress(items.value ?? []);
      finished.value = { purchased, remaining };
      return;
    }
    ownClose = false;
    if (result.error.code === "offline") message = OFFLINE_REASON;
    // 相手が先に終えた。
    else if (result.error.code === "list-not-active")
      message = "このリストは終了しました";
  } catch {
    if (mine !== epoch) return;
    ownClose = false;
  } finally {
    endingList = false;
  }
  showToast(message);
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
  ownDelete = true;
  const mine = epoch;
  try {
    const result = await deleteList(services.lists, groupId, listId.value);
    if (mine !== epoch) return;
    if (result.ok) {
      showToast("リストを削除しました");
      void router.push(listsRoute(list));
      return;
    }
    ownDelete = false;
    showToast(OFFLINE_REASON);
    return;
  } catch {
    if (mine !== epoch) return;
    ownDelete = false;
  } finally {
    endingList = false;
  }
  showToast("リストを削除できませんでした");
}

const target = () => ({ groupId, listId: listId.value, viewerUid });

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
  let result;
  try {
    result = await sentAdditions.track(
      name,
      addToList(
        services.lists,
        target(),
        state.value.list,
        {
          name,
          quantity: quantity ?? DEFAULT_QUANTITY,
          assigneeUid: defaultAssignee(assigneeView.value, viewerUid),
        },
        memberUids.value,
      ),
    );
  } catch {
    showToast("追加できませんでした");
    return;
  } finally {
    adding.delete(key);
  }
  if (!result.ok) {
    const { error } = result;
    if (error.code === "name-too-long")
      addError.value = nameTooLongMessage(error);
    else if (error.code === "total-exceeds-max")
      addError.value = `合計${String(error.total)}：${String(error.max)}を超えます`;
    else if (error.code === "offline") showToast(OFFLINE_REASON);
    else if (error.code !== "name-empty") showToast("追加できませんでした");
    return;
  }
  addError.value = undefined;
  if (quickText.value === submitted) quickText.value = "";
  const added = result.value;
  const shownInCurrentView =
    added.outcome.type === "added" ||
    (added.outcome.type === "merged" &&
      inView(added.outcome, assigneeView.value));
  // 表示中の担当に出ない行を光らせると、後で表示を切り替えたときに光るので、出る行だけにする。
  if (shownInCurrentView)
    flash.value = {
      itemId: added.outcome.itemId,
      seq: (flash.value?.seq ?? 0) + 1,
    };
  showToast(
    addedMessage(added),
    added.outcome.type === "already-applied"
      ? undefined
      : { label: "取り消す", run: () => void undo(added, name) },
  );
}

async function undo(added: AddedToList, name: string) {
  // 取り消しはオンラインの間だけ（ui.md S-12）。
  if (offline.value) {
    showToast(OFFLINE_REASON);
    return;
  }
  try {
    const result = await undoAddToList(services.lists, added);
    if (result.ok) {
      sentAdditions.forget(name);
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
      showToast(reason);
      return;
    }
  } catch {
    // 下で知らせる。
  }
  showToast("取り消せませんでした");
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
      showToast(duplicateNameMessage(result.error.name));
      return;
    }
    if (result.error.code === "offline") {
      showToast(OFFLINE_REASON);
      return;
    }
    if (result.error.code === "item-replaced") {
      showToast("商品が削除・追加し直されたため保存できませんでした");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    saving = false;
  }
  showToast("保存できませんでした");
}

async function deleteItem(confirmed: ItemIdentity) {
  if (saving || state.value.type !== "ready") return;
  saving = true;
  try {
    const result = await deleteListItem(
      services.lists,
      target(),
      state.value.list,
      confirmed,
    );
    if (result.ok) {
      editOpen.value = false;
      showToast("削除しました");
      return;
    }
    if (result.error.code === "item-replaced") {
      showToast("商品が削除・追加し直されたため削除できませんでした");
      return;
    }
    if (result.error.code === "offline") {
      showToast(OFFLINE_REASON);
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    saving = false;
  }
  showToast("削除できませんでした");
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
  const mine = epoch;
  const sheet = itemSheetSeq;
  // 待つ間に画面を離れた・別のリストや商品のシートに移ったら、結果をシートに反映しない。
  const current = () => mine === epoch && sheet === itemSheetSeq;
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

function openChangeStore() {
  actionsOpen.value = false;
  changeStoreOpen.value = true;
}

async function changeStore(storeId: StoreId) {
  if (savingStore) return;
  savingStore = true;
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
  } catch {
    // 下で知らせる。
  } finally {
    savingStore = false;
  }
  showToast("購入先を変更できませんでした");
}
</script>

<template>
  <ShoppingScreen
    :state="state"
    :store-name="store?.name ?? null"
    :members="members ?? []"
    :viewer-uid="viewerUid"
    :view-key="viewKey"
    :unavailable-reason="unavailableReason"
    :flash="flash"
    :unsent-ids="unsentIds"
    footer-target="#app-footer-bar"
    @back="router.push(listsRoute(openedList))"
    @select="select"
    @toggle="toggle"
    @open="openItem"
    @flashed="flash = undefined"
    @reload="attempt++"
    @more="actionsOpen = true"
    @finish="askFinish"
  >
    <template #store-icon>
      <StoreIcon :icon-key="store?.iconKey ?? null" />
    </template>
    <template #status>
      <SyncStatus
        :state="syncState"
        @acknowledge="acknowledgeChecks"
        @retry="retryChecks"
      />
    </template>
    <template #footer>
      <QuickAddBar
        v-if="activeList && state.type === 'ready'"
        v-model:text="quickText"
        :store-id="activeList.storeId"
        :store-name="store?.name ?? ''"
        :staples="staples"
        :items="state.items"
        :sent-keys="sentAdditions.keys.value"
        :error="addError"
        :unavailable-reason="unavailableReason"
        @add="add"
        @update:text="addError = undefined"
      />
    </template>
  </ShoppingScreen>
  <template v-if="readyList && state.type === 'ready'">
    <ItemEditSheet
      v-if="editingItem"
      v-model:open="editOpen"
      :item="editingItem"
      :items="state.items"
      :members="members ?? []"
      :viewer-uid="viewerUid"
      :readonly="!activeList"
      :unavailable-reason="unavailableReason"
      :register-unavailable-reason="registerUnavailableReason"
      @save="saveItem"
      @delete="deleteItem"
      @register="registerStaple"
    />
    <StapleStoreSheet
      :open="choosingStoreFor !== undefined"
      :stores="stores"
      :item-name="choosingStoreFor ?? ''"
      :unavailable-reason="registerUnavailableReason"
      @update:open="closeStoreChoice"
      @register="registerToChosenStore"
    />
  </template>
  <template v-if="readyList">
    <ListActionsSheet
      v-model:open="actionsOpen"
      :list="readyList"
      :unavailable-reason="unavailableReason"
      @change-store="openChangeStore"
      @carry-over="openCarryOver"
      @finish="askFinish"
      @delete="askDelete"
    />
    <ConfirmDialog
      v-model:open="confirmingDelete"
      :title="`『${readyList.name}』を削除しますか`"
      :message="deleteMessage"
      :confirm-label="activeList ? 'リストを削除' : '履歴を削除'"
      danger
      @confirm="remove"
    />
  </template>
  <template v-if="activeList">
    <ConfirmDialog
      v-model:open="confirmingFinish"
      title="買い物を終えますか"
      :message="finishMessage"
      confirm-label="買い物を終える"
      @confirm="finish"
    />
    <ChangeStoreSheet
      v-model:open="changeStoreOpen"
      :stores="stores"
      :current-store-id="activeList.storeId"
      @change="changeStore"
    />
  </template>
  <FinishSummary
    v-if="finished"
    :open="true"
    :purchased="finished.purchased"
    :remaining="finished.remaining"
    @update:open="closeSummary"
    @carry-over="carryOverRemaining"
  />
</template>
