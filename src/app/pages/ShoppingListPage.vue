<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import FinishSummary from "@/features/shopping-lists/components/FinishSummary.vue";
import ItemEditSheet from "@/features/shopping-lists/components/ItemEditSheet.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import QuickAddBar from "@/features/shopping-lists/components/QuickAddBar.vue";
import StapleStoreSheet from "@/features/shopping-lists/components/StapleStoreSheet.vue";
import ShoppingScreen from "@/features/shopping-lists/components/ShoppingScreen.vue";
import SyncStatus from "@/features/shopping-lists/components/SyncStatus.vue";
import type { ListId } from "@/features/shopping-lists/domain/list";
import {
  resolveViewKey,
  toAssigneeView,
  type ViewKey,
} from "@/features/shopping-lists/domain/shopping-view";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useItemActions } from "../composables/item-actions";
import { useListActions } from "../composables/list-actions";
import { useQuickAdd } from "../composables/quick-add";
import { isSavedList } from "../providers/prefetch";
import { measureListShown } from "../providers/render-timing";
import { useSessionStore } from "../providers/session";
import { useShoppingList } from "../composables/shopping-list";
import {
  acknowledgeChecks,
  retryChecks,
  startSyncChecks,
  syncState,
  unsentItems,
} from "../providers/sync-checks";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();

// ルートガードが所属中の利用者だけを通す。
if (session.auth.type !== "signed-in" || session.membership.type !== "member")
  throw new Error("所属していない利用者が買い物画面を開いた");
const viewerUid: UserUid = session.auth.user.uid;
const groupId: GroupId = session.membership.groupId;
const listId = computed(() => String(route.params.listId) as ListId);
const target = { groupId, viewerUid, listId };
startSyncChecks(viewerUid);

const offline = useOffline();
const unavailableReason = computed(() =>
  offline.value ? OFFLINE_REASON : undefined,
);
const unsentIds = computed(() => unsentItems(listId.value));

const shoppingList = useShoppingList(target, offline);
const { members, stores, staples, store, state, readyList, activeList } =
  shoppingList;
// 保存済みかは、開いた時点で決める。開くと保存済みになる。
if (__DEV_TIMING__)
  measureListShown(listId.value, isSavedList(viewerUid, listId.value), () =>
    state.value.type === "ready" ? state.value.items : undefined,
  );

const viewKey = computed(() =>
  resolveViewKey(route.query.who, shoppingList.partnerUid.value),
);
const assigneeView = computed(() =>
  toAssigneeView(viewKey.value, viewerUid, shoppingList.partnerUid.value),
);
function select(key: ViewKey) {
  void router.replace({ query: { ...route.query, who: key } });
}

const { quickText, addError, flash, sentKeys, add } = useQuickAdd(
  target,
  shoppingList,
  assigneeView,
  offline,
);
const {
  editingItem,
  editOpen,
  registerUnavailableReason,
  choosingStoreFor,
  toggle,
  openItem,
  saveItem,
  deleteItem,
  registerStaple,
  registerToChosenStore,
  closeStoreChoice,
} = useItemActions(target, shoppingList, offline);
const {
  actionsOpen,
  changeStoreOpen,
  confirmingFinish,
  confirmingDelete,
  finished,
  finishMessage,
  deleteMessage,
  back,
  askFinish,
  finish,
  closeSummary,
  carryOverRemaining,
  openCarryOver,
  askDelete,
  remove,
  openChangeStore,
  changeStore,
} = useListActions(target, shoppingList, offline);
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
    @back="back"
    @select="select"
    @toggle="toggle"
    @open="openItem"
    @flashed="flash = undefined"
    @reload="shoppingList.reload"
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
        :sent-keys="sentKeys"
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
