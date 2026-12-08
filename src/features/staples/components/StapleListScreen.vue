<script setup lang="ts">
import { Plus } from "@lucide/vue";
import { computed } from "vue";
import type { StapleId } from "../domain/staple";
import {
  showsUsualQuantity,
  type UsualQuantity,
} from "../domain/usual-quantity";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import StoreChoice from "@/shared/components/StoreChoice.vue";
import { showToast } from "@/shared/components/toast";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

interface StapleRowView {
  readonly id: StapleId;
  readonly name: string;
  readonly usualQty: UsualQuantity;
}

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  stores: readonly StoreOption[] | undefined;
  storeId: StoreId | null;
  /** 表示中の購入先の定番。読み込むまでは undefined。 */
  staples: readonly StapleRowView[] | undefined;
  failed: boolean;
  /** 「＋ 定番」を押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{
  selectStore: [storeId: StoreId];
  edit: [stapleId: StapleId];
  add: [];
  reload: [];
}>();

const addUnavailableReason = computed(() => {
  if (props.failed) return "定番を読み込めていません";
  if (props.unavailableReason !== undefined) return props.unavailableReason;
  return props.stores?.length === 0
    ? "先に購入先を追加してください"
    : undefined;
});

// AppButton と同じく、押せないときも押下を受けて理由を出す（ui.md 第7章）。
function add() {
  if (addUnavailableReason.value !== undefined) {
    showToast(addUnavailableReason.value);
    return;
  }
  emit("add");
}

function select(storeId: StoreId | null) {
  if (storeId !== null) emit("selectStore", storeId);
}
</script>

<template>
  <main class="staples" :aria-busy="props.staples === undefined">
    <h1 class="title">定番</h1>
    <ErrorNotice :layer="0" />
    <div v-if="props.failed" class="failed">
      <p class="empty">読み込めませんでした</p>
      <AppButton variant="secondary" @click="emit('reload')">
        再読み込み
      </AppButton>
    </div>
    <template v-else-if="props.stores">
      <p v-if="props.stores.length === 0" class="empty">購入先なし</p>
      <template v-else>
        <StoreChoice
          class="stores"
          label="お店"
          :model-value="props.storeId"
          :stores="props.stores"
          @update:model-value="select"
        />
        <ul v-if="props.staples?.length" class="rows">
          <li v-for="staple in props.staples" :key="staple.id">
            <button type="button" class="row" @click="emit('edit', staple.id)">
              <span class="row-name">{{ staple.name }}</span>
              <span
                v-if="showsUsualQuantity(staple.usualQty)"
                class="row-quantity"
                :aria-label="`いつもの数量 ${String(staple.usualQty)}`"
              >
                ×{{ staple.usualQty }}
              </span>
            </button>
          </li>
        </ul>
        <p v-else-if="props.staples" class="empty">定番なし</p>
      </template>
    </template>
    <Teleport defer to="#app-footer-action">
      <button
        type="button"
        class="add"
        :class="{ 'add-unavailable': addUnavailableReason !== undefined }"
        :aria-disabled="addUnavailableReason !== undefined ? 'true' : undefined"
        @click="add"
      >
        <Plus :size="24" aria-hidden="true" />
        定番
      </button>
    </Teleport>
  </main>
</template>

<style scoped>
.staples {
  display: flex;
  flex-direction: column;

  /* 最後の行が右下の「＋ 定番」に隠れないよう、その高さの分を空ける。 */
  padding: var(--space-6) var(--space-4) calc(var(--button-h) + var(--space-8));
}

.title {
  margin: 0 0 var(--space-5);
  font: var(--text-display);
}

.stores {
  margin: 0 0 var(--space-5);
}

.rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: var(--row-min-h);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-separator);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
}

.row:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.row-name {
  flex: 1 1 auto;
  min-width: 0;
  font: var(--text-item);
  overflow-wrap: anywhere;
}

.row-quantity {
  flex: none;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-full);
  background: var(--color-done-soft);
  color: var(--color-on-done-soft);
  font: var(--text-list-name);
  font-variant-numeric: tabular-nums;
}

.empty {
  margin: var(--space-8) 0;
  font: var(--text-list-name);
  color: var(--color-text-secondary);
  text-align: center;
}

.failed {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  align-items: center;
}

.add {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--button-h);
  padding: var(--space-2) var(--space-5);
  border: 0;
  border-radius: var(--radius-fab);
  background: var(--color-action);
  color: var(--color-on-action);
  font: var(--text-button);
  cursor: pointer;
}

.add-unavailable {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
  cursor: not-allowed;
}

.add:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
