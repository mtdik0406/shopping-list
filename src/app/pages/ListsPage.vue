<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useGroupLists } from "../composables/group-lists";
import { startListOpen } from "../providers/render-timing";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useStoreActions } from "../composables/store-actions";
import { useOffline } from "../providers/connectivity";
import {
  acknowledgeChecks,
  retryChecks,
  startSyncChecks,
  syncState,
  unsentLists,
} from "../providers/sync-checks";
import {
  createList,
  type NewListInput,
} from "@/features/shopping-lists/application/create-list";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListOverview, {
  type HistoryMonthView,
  type ListCardView,
} from "@/features/shopping-lists/components/ListOverview.vue";
import SyncStatus from "@/features/shopping-lists/components/SyncStatus.vue";
import type { ListEntry } from "@/features/shopping-lists/application/shopping-list-repository";
import {
  displayedStoreName,
  groupHistoryByMonth,
  type ListId,
  type ListTab,
  resolveListTab,
} from "@/features/shopping-lists/domain/list";
import type { StoreInput } from "@/features/stores/application/save-store";
import StoreEditSheet from "@/features/stores/components/StoreEditSheet.vue";
import type { StoreId } from "@/features/stores/domain/store";
import { clearError, showError } from "@/shared/components/error-notice";
import { calendarDateOf } from "@/shared/utils/calendar-date";

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const tab = computed(() => resolveListTab(route.query.tab));
const {
  stores,
  lists,
  history: closedLists,
  progress,
  failed,
  reload,
} = useGroupLists(computed(() => tab.value === "closed"));
if (session.auth.type === "signed-in") startSyncChecks(session.auth.user.uid);
// 一覧ではオフライン・送信中の帯を出さず、カードの「未送信あり」で示す（ui.md S-10）。
const listSyncState = computed(() => ({
  ...syncState.value,
  offline: false,
  sending: false,
}));
const today = ref(calendarDateOf(new Date()));
const creating = ref(false);
const chosenStoreId = ref<StoreId | null>(null);
const addingStore = ref(false);
const storeActions = useStoreActions(() => stores.value ?? []);
let busy = false;

// 開いたまま日付が変わったときに、戻ってきた時点で今日を読み直す。
function refreshToday() {
  today.value = calendarDateOf(new Date());
}
function onVisible() {
  if (document.visibilityState === "visible") refreshToday();
}
document.addEventListener("visibilitychange", onVisible);
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", onVisible);
});

function openCreate() {
  refreshToday();
  creating.value = true;
}

const storesById = computed(
  () => new Map((stores.value ?? []).map((s) => [s.id, s])),
);

function toCard(list: ListEntry): ListCardView {
  const store = storesById.value.get(list.storeId);
  return {
    id: list.id,
    name: list.name,
    storeName: displayedStoreName(list, store?.name ?? ""),
    iconKey: store?.iconKey ?? null,
    progress: progress.value.get(list.id),
    unsent: unsentLists.value.has(list.id),
  };
}

const offline = useOffline();
const cards = computed<readonly ListCardView[] | undefined>(() => {
  // 利用中のリストがないと、購読はサーバーが応えるまで知らせないので、オフラインでは0件として出す。
  const active = lists.value ?? (offline.value ? [] : undefined);
  if (!active || !stores.value) return undefined;
  return active.map(toCard);
});

const history = computed<readonly HistoryMonthView[] | undefined>(() => {
  if (!closedLists.value || !stores.value) return undefined;
  return groupHistoryByMonth(closedLists.value).map((month) => ({
    ...month,
    lists: month.lists.map(toCard),
  }));
});

function selectTab(key: ListTab) {
  void router.replace({ query: { ...route.query, tab: key } });
}

function open(id: ListId) {
  if (__DEV_TIMING__) startListOpen(id);
  void router.push({ name: "list", params: { listId: id } });
}

// ui.md S-11：その場で追加し、追加したお店を選ぶ。
async function addStore(input: StoreInput) {
  const added = await storeActions.add(input);
  if (!added) return;
  chosenStoreId.value = added.value;
  addingStore.value = false;
}

const CREATE_FAILED = "リストを作成できませんでした";

async function create(input: NewListInput) {
  if (busy || session.membership.type !== "member") return;
  busy = true;
  clearError();
  try {
    const result = await createList(
      appServices().lists,
      session.membership.groupId,
      input,
      calendarDateOf(new Date()),
    );
    if (result.ok) {
      creating.value = false;
      open(result.value);
      return;
    }
    if (result.error.code === "date-past") {
      refreshToday();
      showError(
        CREATE_FAILED,
        "日付が変わりました。いつ買うかを選び直してください",
      );
      return;
    }
    // 追加した購入先が一覧に届く前に、相手に削除されたときも選び直させる。
    if (result.error.code === "store-not-found") {
      chosenStoreId.value = stores.value?.[0]?.id ?? null;
      showError(CREATE_FAILED, "購入先が見つかりません");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError(CREATE_FAILED);
}
</script>

<template>
  <ListOverview
    :today="today"
    :tab="tab"
    :lists="cards"
    :history="history"
    :failed="failed"
    @open="open"
    @create="openCreate"
    @reload="reload"
    @select-tab="selectTab"
  >
    <template #status>
      <SyncStatus
        :state="listSyncState"
        @acknowledge="acknowledgeChecks"
        @retry="retryChecks"
      />
    </template>
  </ListOverview>
  <CreateListSheet
    v-model:open="creating"
    v-model:store-id="chosenStoreId"
    :stores="stores ?? []"
    :today="today"
    @create="create"
    @add-store="addingStore = true"
  />
  <StoreEditSheet
    v-model:open="addingStore"
    :stores="stores ?? []"
    :editing="null"
    :busy="storeActions.busy.value"
    @save="addStore"
  />
</template>
