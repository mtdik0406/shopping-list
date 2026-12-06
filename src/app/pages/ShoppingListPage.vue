<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { Member } from "@/features/groups/application/member-directory";
import type { GroupId } from "@/features/groups/domain/group-id";
import { isGroupMember } from "@/features/groups/domain/member-uids";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import type { OpenedList } from "@/features/shopping-lists/application/shopping-list-repository";
import { togglePurchased } from "@/features/shopping-lists/application/toggle-purchased";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import ShoppingScreen, {
  type ScreenState,
} from "@/features/shopping-lists/components/ShoppingScreen.vue";
import type { ListItem } from "@/features/shopping-lists/domain/item";
import {
  acceptsChanges,
  type ListId,
} from "@/features/shopping-lists/domain/list";
import {
  partnerOf,
  resolveViewKey,
  type ViewKey,
} from "@/features/shopping-lists/domain/shopping-view";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import { showToast } from "@/shared/components/toast";
import type { ObserveError } from "@/shared/utils/observer";
import {
  calendarDateOf,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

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
const store = ref<StoreOption | null>(null);
const stores = ref<readonly StoreOption[]>([]);
const actionsOpen = ref(false);
const changingStore = ref(false);
let changing = false;

let membershipCheck: Promise<MembershipCheck> | undefined;
type MembershipCheck = "removed" | "member" | "unknown";

/** 除外された後は、起動時と同じ振り分けで S-35 を開く（ui.md 3.3）。重なった呼び出しは同じ結果を待つ。 */
function leaveIfRemoved(): Promise<MembershipCheck> {
  membershipCheck ??= (async (): Promise<MembershipCheck> => {
    try {
      await session.refreshMembership();
      if (session.membership.type === "member") return "member";
      await router.replace({ name: "lists" });
      return "removed";
    } catch {
      return "unknown";
    }
  })().finally(() => {
    membershipCheck = undefined;
  });
  return membershipCheck;
}

async function fail(error: ObserveError) {
  if (
    error.code === "permission-denied" &&
    (await leaveIfRemoved()) === "removed"
  )
    return;
  failed.value = true;
}

async function checkRemoval(memberUids: readonly UserUid[]) {
  if (isGroupMember(memberUids, viewerUid)) return;
  if ((await leaveIfRemoved()) === "unknown") failed.value = true;
}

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
        next: (uids) => void checkRemoval(uids),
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

const storeId = computed(() =>
  opened.value?.type === "found" ? opened.value.list.storeId : undefined,
);
watch(
  storeId,
  (id, _, onCleanup) => {
    store.value = null;
    if (id === undefined) return;
    onCleanup(
      services.stores.observeStore(groupId, id, {
        next: (value) => (store.value = value),
        error: (error) => void fail(error),
      }),
    );
  },
  { immediate: true },
);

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

const activeList = computed(() =>
  state.value.type === "ready" && acceptsChanges(state.value.list)
    ? state.value.list
    : undefined,
);
watch(activeList, (list) => {
  if (list) return;
  actionsOpen.value = false;
  changingStore.value = false;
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
  result.value.catch(() => {
    showToast("チェックを反映できませんでした");
  });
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
    @back="router.push({ name: 'lists' })"
    @select="select"
    @toggle="toggle"
    @reload="attempt++"
    @more="actionsOpen = true"
  >
    <template #store-icon>
      <StoreIcon :icon-key="store?.iconKey ?? null" />
    </template>
  </ShoppingScreen>
  <template v-if="activeList">
    <ListActionsSheet
      v-model:open="actionsOpen"
      @change-store="openChangeStore"
    />
    <ChangeStoreSheet
      v-model:open="changingStore"
      :stores="stores"
      :current-store-id="activeList.storeId"
      @change="changeStore"
    />
  </template>
</template>
