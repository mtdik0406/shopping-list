<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import type { StoreInput } from "@/features/stores/application/save-store";
import StoreEditSheet from "@/features/stores/components/StoreEditSheet.vue";
import StoreListScreen from "@/features/stores/components/StoreListScreen.vue";
import {
  isStoreInUse,
  type StoreId,
  type StoreOption,
} from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { useStoreActions } from "../composables/store-actions";

const router = useRouter();
const session = useSessionStore();
const services = appServices();

// ルートガードが所属中の利用者だけを通す。
if (session.auth.type !== "signed-in" || session.membership.type !== "member")
  throw new Error("所属していない利用者が購入先の画面を開いた");
const viewerUid: UserUid = session.auth.user.uid;
const groupId: GroupId = session.membership.groupId;

const attempt = ref(0);
const failed = ref(false);
const stores = shallowRef<readonly StoreOption[]>();
const referencedIds = shallowRef<ReadonlySet<StoreId>>();
const sheetOpen = ref(false);
const editingId = ref<StoreId | null>(null);

const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
  failed.value = true;
});
const offline = useOffline();
const unavailableReason = computed(() =>
  offline.value ? OFFLINE_REASON : undefined,
);
const actions = useStoreActions(() => stores.value ?? []);

watch(
  attempt,
  (_, __, onCleanup) => {
    failed.value = false;
    stores.value = undefined;
    referencedIds.value = undefined;
    const unsubscribes = [
      services.members.observeMemberUids(groupId, {
        next: (uids) => void checkMembers(uids),
        error: (error) => void fail(error),
      }),
      services.stores.observeAll(groupId, {
        next: (value) => (stores.value = value),
        error: (error) => void fail(error),
      }),
      services.stores.observeReferencedIds(groupId, {
        next: (value) => (referencedIds.value = value),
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

const editing = computed(
  () => stores.value?.find((s) => s.id === editingId.value) ?? null,
);
const editingInUse = computed(
  () =>
    editing.value !== null &&
    referencedIds.value !== undefined &&
    isStoreInUse(editing.value.id, referencedIds.value),
);
// 編集中に相手が削除したら、シートを閉じる。
watch(editing, (store) => {
  if (editingId.value !== null && store === null) sheetOpen.value = false;
});

function openAdd() {
  editingId.value = null;
  sheetOpen.value = true;
}

function openEdit(store: StoreOption) {
  if (offline.value) {
    showToast(OFFLINE_REASON);
    return;
  }
  editingId.value = store.id;
  sheetOpen.value = true;
}

async function save(input: StoreInput) {
  const done =
    editingId.value === null
      ? await actions.add(input)
      : await actions.edit(editingId.value, input);
  if (done) sheetOpen.value = false;
}

async function remove(storeId: StoreId) {
  if (await actions.remove(storeId)) sheetOpen.value = false;
}
</script>

<template>
  <StoreListScreen
    :stores="stores"
    :referenced-ids="referencedIds"
    :failed="failed"
    :unavailable-reason="unavailableReason"
    @back="router.push({ name: 'settings' })"
    @edit="openEdit"
    @add="openAdd"
    @reload="attempt++"
  />
  <StoreEditSheet
    v-model:open="sheetOpen"
    :stores="stores ?? []"
    :editing="editing"
    :in-use="editingInUse"
    :busy="actions.busy.value"
    :unavailable-reason="unavailableReason"
    @save="save"
    @delete="remove"
  />
</template>
