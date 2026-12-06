<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useGroupLists } from "../providers/group-lists";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useUnreflected } from "../providers/unreflected";
import {
  createList,
  type NewListInput,
} from "@/features/shopping-lists/application/create-list";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListOverview, {
  type HistoryMonthView,
  type ListCardView,
} from "@/features/shopping-lists/components/ListOverview.vue";
import UnreflectedBar from "@/features/shopping-lists/components/UnreflectedBar.vue";
import type { ListEntry } from "@/features/shopping-lists/application/shopping-list-repository";
import {
  displayedStoreName,
  groupHistoryByMonth,
  isActiveList,
  type ListId,
  type ListTab,
  resolveListTab,
} from "@/features/shopping-lists/domain/list";
import { showToast } from "@/shared/components/toast";
import { calendarDateOf } from "@/shared/utils/calendar-date";

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const tab = computed(() => resolveListTab(route.query.tab));
const { stores, lists, progress, failed, reload } = useGroupLists(
  computed(() => tab.value === "closed"),
);
const unreflected =
  session.auth.type === "signed-in"
    ? useUnreflected(session.auth.user.uid)
    : undefined;
const today = ref(calendarDateOf(new Date()));
const creating = ref(false);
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
  };
}

const cards = computed<readonly ListCardView[] | undefined>(() => {
  if (!lists.value || !stores.value) return undefined;
  return lists.value.filter(isActiveList).map(toCard);
});

const history = computed<readonly HistoryMonthView[] | undefined>(() => {
  if (!lists.value || !stores.value) return undefined;
  const closed = lists.value.flatMap((list) =>
    list.closedAt === null ? [] : [{ ...list, closedAt: list.closedAt }],
  );
  return groupHistoryByMonth(closed).map((month) => ({
    ...month,
    lists: month.lists.map(toCard),
  }));
});

function selectTab(key: ListTab) {
  void router.replace({ query: { ...route.query, tab: key } });
}

function open(id: ListId) {
  void router.push({ name: "list", params: { listId: id } });
}

async function create(input: NewListInput) {
  if (busy || session.membership.type !== "member") return;
  busy = true;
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
      showToast("日付が変わりました。いつ買うかを選び直してください");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showToast("リストを作成できませんでした");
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
    <template v-if="unreflected" #status>
      <UnreflectedBar
        :checks="unreflected.checks.value"
        @acknowledge="unreflected.acknowledge"
      />
    </template>
  </ListOverview>
  <CreateListSheet
    v-model:open="creating"
    :stores="stores ?? []"
    :today="today"
    @create="create"
  />
</template>
