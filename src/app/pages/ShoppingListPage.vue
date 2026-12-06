<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import { closeList } from "@/features/shopping-lists/application/close-list";
import { deleteList } from "@/features/shopping-lists/application/delete-list";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import FinishSummary from "@/features/shopping-lists/components/FinishSummary.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import ShoppingScreen, {
  type ScreenState,
} from "@/features/shopping-lists/components/ShoppingScreen.vue";
import UnreflectedBar from "@/features/shopping-lists/components/UnreflectedBar.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import {
  acceptsChanges,
  type ActiveList,
  type ClosedList,
  type ListId,
  listProgress,
} from "@/features/shopping-lists/domain/list";
import {
  partnerOf,
  resolveViewKey,
  type ViewKey,
} from "@/features/shopping-lists/domain/shopping-view";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import { showToast } from "@/shared/components/toast";
import {
  calendarDateOf,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import { useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../providers/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { recordUnreflected, useUnreflected } from "../providers/unreflected";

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
const actionsOpen = ref(false);
const changingStore = ref(false);
const confirmingFinish = ref(false);
const confirmingDelete = ref(false);
// 終えた直後の表示（ui.md S-12）。閉じると一覧へ戻る（F6）。
const finished = ref<{ purchased: number } | undefined>();
let changing = false;
let busy = false;
// 自分の終了・削除を、相手の操作として知らせないため。
let ownClose = false;
let ownDelete = false;
// 終了・削除を待つ間に画面を離れた・別のリストに移ったら、結果を画面に出さない。
let epoch = 0;
onBeforeUnmount(() => {
  epoch++;
});

const offline = useOffline();
const OFFLINE_REASON = "オフラインのため使えません";
const unavailableReason = computed(() =>
  offline.value ? OFFLINE_REASON : undefined,
);
const unreflected = useUnreflected(viewerUid);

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
      services.lists.observeItems(groupId, id, {
        next: (value) => (items.value = value),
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
    return { type: "loading" };
  const { list, closedAt } = opened.value;
  return {
    type: "ready",
    list,
    closedOn:
      closedAt === null ? null : formatCalendarDate(calendarDateOf(closedAt)),
    items: items.value,
  };
});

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
  changingStore.value = false;
  confirmingFinish.value = false;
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
  if (acceptsChanges(previous.list) && !acceptsChanges(next.list) && !ownClose)
    showToast("このリストは終了しました");
});

/** 履歴から開いたリストは、履歴のタブへ戻す（ui.md S-10）。 */
function listsRoute(list: ActiveList | ClosedList | undefined) {
  return list && !acceptsChanges(list)
    ? { name: "lists", query: { tab: "closed" } }
    : { name: "lists" };
}

const partnerName = computed(() => {
  const uid = partnerOf(
    (members.value ?? []).map((m) => m.uid),
    viewerUid,
  );
  return members.value?.find((m) => m.uid === uid)?.nickname;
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

const viewKey = computed(() =>
  resolveViewKey(
    route.query.who,
    partnerOf(
      (members.value ?? []).map((m) => m.uid),
      viewerUid,
    ),
  ),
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
  const listName = state.value.list.name;
  result.value.then(
    (outcome) => {
      // 所属がないための拒否は、帯ではなく S-35 で伝える（ui.md 6.1）。
      if (outcome.type === "unreflected")
        recordUnreflected(viewerUid, {
          listName,
          itemName: item.name,
          reason: outcome.reason,
        });
    },
    () => {
      showToast("チェックを反映できませんでした");
    },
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
  if (busy || !list) return;
  busy = true;
  ownClose = true;
  const mine = epoch;
  let message = "買い物を終えられませんでした";
  try {
    const result = await closeList(services.lists, groupId, listId.value, list);
    if (mine !== epoch) return;
    if (result.ok) {
      finished.value = {
        purchased: listProgress(items.value ?? []).purchased,
      };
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
    busy = false;
  }
  showToast(message);
}

function closeSummary(open: boolean) {
  if (open) return;
  finished.value = undefined;
  void router.push({ name: "lists" });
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
  if (busy || !list) return;
  busy = true;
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
    busy = false;
  }
  showToast("リストを削除できませんでした");
}

function openChangeStore() {
  actionsOpen.value = false;
  changingStore.value = true;
}

async function changeStore(storeId: StoreId) {
  if (changing) return;
  changing = true;
  try {
    const result = await changeListStore(
      services.lists,
      groupId,
      listId.value,
      storeId,
    );
    if (result.ok) {
      changingStore.value = false;
      showToast("購入先を変更しました");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    changing = false;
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
    @back="router.push(listsRoute(readyList))"
    @select="select"
    @toggle="toggle"
    @reload="attempt++"
    @more="actionsOpen = true"
    @finish="askFinish"
  >
    <template #store-icon>
      <StoreIcon :icon-key="store?.iconKey ?? null" />
    </template>
    <template #status>
      <UnreflectedBar
        :checks="unreflected.checks.value"
        @acknowledge="unreflected.acknowledge"
      />
    </template>
  </ShoppingScreen>
  <template v-if="readyList">
    <ListActionsSheet
      v-model:open="actionsOpen"
      :list="readyList"
      :unavailable-reason="unavailableReason"
      @change-store="openChangeStore"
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
      v-model:open="changingStore"
      :stores="stores"
      :current-store-id="activeList.storeId"
      @change="changeStore"
    />
  </template>
  <FinishSummary
    v-if="finished"
    :open="true"
    :purchased="finished.purchased"
    @update:open="closeSummary"
  />
</template>
