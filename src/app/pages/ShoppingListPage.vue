<script setup lang="ts">
import { ChevronLeft, Ellipsis } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useGroupLists } from "../providers/group-lists";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";
import { changeListStore } from "@/features/shopping-lists/application/change-list-store";
import ChangeStoreSheet from "@/features/shopping-lists/components/ChangeStoreSheet.vue";
import ListActionsSheet from "@/features/shopping-lists/components/ListActionsSheet.vue";
import {
  displayedStoreName,
  type ListId,
} from "@/features/shopping-lists/domain/list";
import type { StoreId } from "@/features/stores/domain/store";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import { showToast } from "@/shared/components/toast";

// S-12 買い物画面のうち、購入先の変更（S-15）に要るヘッダーと「…」だけを置く。商品の表示は #101 の画面で置き換える。
const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const listId = computed(() => String(route.params.listId) as ListId);
const { stores, lists } = useGroupLists({ withProgress: false });
const actionsOpen = ref(false);
const changingStore = ref(false);
let busy = false;

const list = computed(() => lists.value?.find((l) => l.id === listId.value));
const store = computed(() =>
  stores.value?.find((s) => s.id === list.value?.storeId),
);

// 開いている間に相手が削除したときなど、リストがなくなったら一覧へ戻す。
watch(list, (value) => {
  if (lists.value && !value) void router.replace({ name: "lists" });
});

function back() {
  void router.push({ name: "lists" });
}

function openChangeStore() {
  actionsOpen.value = false;
  changingStore.value = true;
}

async function changeStore(storeId: StoreId) {
  if (busy || session.membership.type !== "member") return;
  busy = true;
  try {
    const result = await changeListStore(
      appServices().listRepository,
      session.membership.groupId,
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
    busy = false;
  }
  showToast("購入先を変更できませんでした");
}
</script>

<template>
  <main v-if="list" class="list-page">
    <header class="list-header">
      <button type="button" class="icon-button" aria-label="戻る" @click="back">
        <ChevronLeft :size="24" aria-hidden="true" />
      </button>
      <span class="list-header-icon">
        <StoreIcon :icon-key="store?.iconKey ?? null" />
      </span>
      <div class="list-header-text">
        <h1 class="list-header-name">{{ list.name }}</h1>
        <p class="list-header-store">
          {{ displayedStoreName(list, store?.name ?? "") }}
        </p>
      </div>
      <button
        v-if="list.status === 'active'"
        type="button"
        class="icon-button list-header-more"
        aria-label="その他"
        @click="actionsOpen = true"
      >
        <Ellipsis :size="20" aria-hidden="true" />
      </button>
    </header>
    <ListActionsSheet
      v-model:open="actionsOpen"
      @change-store="openChangeStore"
    />
    <ChangeStoreSheet
      v-if="list.status === 'active'"
      v-model:open="changingStore"
      :stores="stores ?? []"
      :current-store-id="list.storeId"
      @change="changeStore"
    />
  </main>
</template>

<style scoped>
.list-page {
  padding: var(--space-2) var(--space-4);
}

.list-header {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.icon-button {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.icon-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.list-header-more {
  background: var(--color-muted);
}

.list-header-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--color-muted);
}

.list-header-text {
  flex: 1 1 auto;
  min-width: 0;
}

.list-header-name {
  margin: 0;
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}

.list-header-store {
  margin: 0;
  font: var(--text-caption);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}
</style>
