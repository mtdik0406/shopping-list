<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { useGroupLists } from "../providers/group-lists";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import {
  createList,
  type NewListInput,
} from "@/features/shopping-lists/application/create-list";
import CreateListSheet from "@/features/shopping-lists/components/CreateListSheet.vue";
import ListOverview, {
  type ListCardView,
} from "@/features/shopping-lists/components/ListOverview.vue";
import type { ListId } from "@/features/shopping-lists/domain/list";
import { showToast } from "@/shared/components/toast";
import { calendarDateOf } from "@/shared/utils/calendar-date";

const session = useSessionStore();
const router = useRouter();
const { stores, lists, progress } = useGroupLists({ withProgress: true });
const today = calendarDateOf(new Date());
const creating = ref(false);
let busy = false;

const cards = computed<readonly ListCardView[] | undefined>(() => {
  if (!lists.value || !stores.value) return undefined;
  const byId = new Map(stores.value.map((s) => [s.id, s]));
  return lists.value
    .filter((list) => list.status === "active")
    .map((list) => {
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

async function create(input: NewListInput) {
  if (busy || session.membership.type !== "member") return;
  busy = true;
  try {
    const result = await createList(
      appServices().listRepository,
      session.membership.groupId,
      input,
    );
    if (result.ok) {
      creating.value = false;
      open(result.value);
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
    @open="open"
    @create="creating = true"
  />
  <CreateListSheet
    v-model:open="creating"
    :stores="stores ?? []"
    :today="today"
    @create="create"
  />
</template>
