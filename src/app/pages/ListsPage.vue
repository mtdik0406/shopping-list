<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { useGroupLists } from "../providers/group-lists";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useStoreActions } from "../providers/store-actions";
import {
  createList,
  type NewListInput,
} from "@/features/shopping-lists/application/create-list";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListOverview, {
  type ListCardView,
} from "@/features/shopping-lists/components/ListOverview.vue";
import {
  isActiveList,
  type ListId,
} from "@/features/shopping-lists/domain/list";
import type { StoreInput } from "@/features/stores/application/save-store";
import StoreEditSheet from "@/features/stores/components/StoreEditSheet.vue";
import type { StoreId } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import { calendarDateOf } from "@/shared/utils/calendar-date";

const session = useSessionStore();
const router = useRouter();
const { stores, lists, progress, failed, reload } = useGroupLists();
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

const cards = computed<readonly ListCardView[] | undefined>(() => {
  if (!lists.value || !stores.value) return undefined;
  const byId = new Map(stores.value.map((s) => [s.id, s]));
  return lists.value.filter(isActiveList).map((list) => {
    const store = byId.get(list.storeId);
    return {
      id: list.id,
      name: list.name,
      storeName: store?.name ?? "",
      iconKey: store?.iconKey ?? null,
      progress: progress.value.get(list.id),
    };
  });
});

function open(id: ListId) {
  void router.push({ name: "list", params: { listId: id } });
}

// ui.md S-11：その場で追加し、追加したお店を選ぶ。
async function addStore(input: StoreInput) {
  const added = await storeActions.add(input);
  if (!added) return;
  chosenStoreId.value = added.value;
  addingStore.value = false;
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
    // 追加した購入先が一覧に届く前に、相手に削除されたときも選び直させる。
    if (result.error.code === "store-not-found") {
      chosenStoreId.value = stores.value?.[0]?.id ?? null;
      showToast("購入先が見つかりません");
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
    :lists="cards"
    :failed="failed"
    @open="open"
    @create="openCreate"
    @reload="reload"
  />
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
