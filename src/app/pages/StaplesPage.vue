<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { StapleEntry } from "@/features/staples/application/staple-repository";
import type { StapleInput } from "@/features/staples/application/save-staple";
import StapleEditSheet from "@/features/staples/components/StapleEditSheet.vue";
import StapleListScreen from "@/features/staples/components/StapleListScreen.vue";
import type { StapleId } from "@/features/staples/domain/staple";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../providers/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useStapleActions } from "../providers/staple-actions";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();

const attempt = ref(0);
const failed = ref(false);
const stores = shallowRef<readonly StoreOption[]>();
const staples = shallowRef<readonly StapleEntry[]>();
const sheetOpen = ref(false);
const editingId = ref<StapleId | null>(null);

const offline = useOffline();
const unavailableReason = computed(() =>
  offline.value ? OFFLINE_REASON : undefined,
);
const actions = useStapleActions(() => staples.value ?? []);

// ルートガードを通さずに描画したとき（所属していない）は、何も購読しない。
if (session.auth.type === "signed-in" && session.membership.type === "member") {
  const groupId = session.membership.groupId;
  const { fail, checkMembers } = useRemovalCheck(session.auth.user.uid, () => {
    failed.value = true;
  });
  watch(
    attempt,
    (_, __, onCleanup) => {
      failed.value = false;
      stores.value = undefined;
      staples.value = undefined;
      const services = appServices();
      const unsubscribes = [
        services.members.observeMemberUids(groupId, {
          next: (uids) => void checkMembers(uids),
          error: (error) => void fail(error),
        }),
        services.stores.observeAll(groupId, {
          next: (value) => (stores.value = value),
          error: (error) => void fail(error),
        }),
        services.staples.observeAll(groupId, {
          next: (value) => (staples.value = value),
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
}

// 表示するお店は ?store= の購入先。指定がない・見つからないときは、並びの先頭のお店（ui.md S-20）。
const storeId = computed((): StoreId | null => {
  const list = stores.value ?? [];
  const requested = route.query.store;
  return list.find((s) => s.id === requested)?.id ?? list[0]?.id ?? null;
});

const shown = computed(() =>
  staples.value === undefined
    ? undefined
    : staples.value.filter((s) => s.storeId === storeId.value),
);

function selectStore(id: StoreId) {
  void router.replace({ query: { ...route.query, store: id } });
}

const editing = computed(
  () => staples.value?.find((s) => s.id === editingId.value) ?? null,
);
// 編集中に相手が削除・名称変更したら、シートを閉じる。
watch(editing, (staple) => {
  if (editingId.value !== null && staple === null) sheetOpen.value = false;
});

// シートを開くたびと画面を離れたときに進める。保存・削除を待つ間に、別のシートを開いた・画面を離れたら、
// 結果をシートと URL に反映しない。
let epoch = 0;
onBeforeUnmount(() => {
  epoch++;
});

function openAdd() {
  epoch++;
  editingId.value = null;
  sheetOpen.value = true;
}

function openEdit(id: StapleId) {
  if (offline.value) {
    showToast(OFFLINE_REASON);
    return;
  }
  epoch++;
  editingId.value = id;
  sheetOpen.value = true;
}

async function save(input: StapleInput) {
  const id = editingId.value;
  const mine = epoch;
  const done =
    id === null ? await actions.add(input) : await actions.edit(id, input);
  if (!done || mine !== epoch) return;
  // 変更後の購入先を表示する。編集の ID は移した先の ID に変わるので、閉じてから更新する。
  sheetOpen.value = false;
  editingId.value = null;
  if (input.storeId !== storeId.value) selectStore(input.storeId);
}

async function remove(id: StapleId) {
  const mine = epoch;
  if ((await actions.remove(id)) && mine === epoch) sheetOpen.value = false;
}
</script>

<template>
  <StapleListScreen
    :stores="stores"
    :store-id="storeId"
    :staples="shown"
    :failed="failed"
    :unavailable-reason="unavailableReason"
    @select-store="selectStore"
    @edit="openEdit"
    @add="openAdd"
    @reload="attempt++"
  />
  <StapleEditSheet
    v-model:open="sheetOpen"
    :stores="stores ?? []"
    :staples="staples ?? []"
    :editing="editing"
    :default-store-id="storeId"
    :busy="actions.busy.value"
    :unavailable-reason="unavailableReason"
    @save="save"
    @delete="remove"
  />
</template>
