<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import {
  type CarryOverInput,
  carryOverToNewList,
  newCarryOverAttempt,
} from "@/features/shopping-lists/application/carry-over";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import CarryOverScreen, {
  type CarryOverState,
} from "@/features/shopping-lists/components/CarryOverScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import type { ListId } from "@/features/shopping-lists/domain/list";
import type { StoreOption } from "@/features/stores/domain/store";
import { clearError, showError } from "@/shared/components/error-notice";
import { showToast } from "@/shared/components/toast";
import { calendarDateOf } from "@/shared/utils/calendar-date";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const services = appServices();

// ルートガードが所属中の利用者だけを通す。
if (session.auth.type !== "signed-in" || session.membership.type !== "member")
  throw new Error("所属していない利用者が引き継ぎの画面を開いた");
const viewerUid: UserUid = session.auth.user.uid;
const groupId: GroupId = session.membership.groupId;

const listId = computed(() => String(route.params.listId) as ListId);
const attempt = ref(0);
const failed = ref(false);
const opened = ref<OpenedList | undefined>();
const items = ref<readonly ListItem[] | undefined>();
const members = ref<readonly Member[] | undefined>();
const stores = ref<readonly StoreOption[]>([]);
// 名前の日付（明日）は、開いた日で決める（ui.md S-18）。
const today = calendarDateOf(new Date());
const creation = newCarryOverAttempt(services.lists, groupId);
let busy = false;
let leaving = false;
onBeforeUnmount(() => {
  leaving = true;
});

const offline = useOffline();

const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
  failed.value = true;
});

watch(
  [listId, attempt],
  ([id], _, onCleanup) => {
    failed.value = false;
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

const state = computed((): CarryOverState => {
  if (failed.value) return { type: "failed" };
  if (opened.value?.type === "missing") return { type: "missing" };
  if (
    opened.value?.type !== "found" ||
    items.value === undefined ||
    members.value === undefined
  )
    return { type: "loading" };
  return { type: "ready", list: opened.value.list, items: items.value };
});

const storeName = computed(() => {
  if (opened.value?.type !== "found") return null;
  const { storeId } = opened.value.list;
  return stores.value.find((s) => s.id === storeId)?.name ?? null;
});

// 開いている間に相手が削除したら、一覧へ戻す（FR-026・037）。
watch(opened, (next, previous) => {
  if (previous?.type !== "found" || next?.type !== "missing") return;
  showToast("このリストは削除されました");
  void router.push({ name: "lists" });
});

async function create(input: CarryOverInput) {
  if (busy || state.value.type !== "ready") return;
  busy = true;
  clearError();
  const { list, items: sourceItems } = state.value;
  let reason: string | undefined;
  try {
    const result = await carryOverToNewList(
      services.lists,
      groupId,
      { id: listId.value, list, items: sourceItems },
      input,
      {
        uids: (members.value ?? []).map((m) => m.uid),
        operator: viewerUid,
      },
      today,
      creation,
    );
    if (leaving) return;
    if (result.ok) {
      void router.replace({ name: "list", params: { listId: result.value } });
      return;
    }
    const { error } = result;
    if (error.code === "store-not-found") reason = "購入先が見つかりません";
    else if (error.code === "source-missing")
      reason = "このリストは削除されました";
    else if (error.code === "invalid-item" || error.code === "duplicate-item")
      reason = `『${error.name}』は引き継げません`;
  } catch {
    if (leaving) return;
  } finally {
    busy = false;
  }
  showError("リストを作成できませんでした", reason);
}
</script>

<template>
  <CarryOverScreen
    :state="state"
    :store-name="storeName"
    :members="members ?? []"
    :viewer-uid="viewerUid"
    :today="today"
    :unavailable-reason="offline ? OFFLINE_REASON : undefined"
    footer-target="#app-footer-bar"
    @back="router.push({ name: 'list', params: { listId } })"
    @reload="attempt++"
    @create="create"
  />
</template>
