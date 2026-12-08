<script setup lang="ts">
import { ChevronLeft, Plus } from "@lucide/vue";
import { computed } from "vue";
import { isStoreInUse, type StoreId, type StoreOption } from "../domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import StoreIcon from "@/shared/components/StoreIcon.vue";
import { showToast } from "@/shared/components/toast";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  stores: readonly StoreOption[] | undefined;
  /** 読み込むまでは undefined で、使用中／未使用を出さない。 */
  referencedIds: ReadonlySet<StoreId> | undefined;
  failed: boolean;
  /** 「＋ 購入先」を押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{
  back: [];
  edit: [store: StoreOption];
  add: [];
  reload: [];
}>();

const addUnavailableReason = computed(() =>
  props.failed ? "購入先を読み込めていません" : props.unavailableReason,
);

// AppButton と同じく、押せないときも押下を受けて理由を出す（ui.md 第7章）。
function add() {
  if (addUnavailableReason.value !== undefined) {
    showToast(addUnavailableReason.value);
    return;
  }
  emit("add");
}
</script>

<template>
  <main class="stores" :aria-busy="props.stores === undefined">
    <header class="top">
      <button
        type="button"
        class="icon-button"
        aria-label="設定へ戻る"
        @click="emit('back')"
      >
        <ChevronLeft :size="24" aria-hidden="true" />
      </button>
      <h1 class="title">購入先</h1>
    </header>
    <ErrorNotice :layer="0" />
    <div v-if="props.failed" class="failed">
      <p class="empty">読み込めませんでした</p>
      <AppButton variant="secondary" @click="emit('reload')">
        再読み込み
      </AppButton>
    </div>
    <ul v-else-if="props.stores?.length" class="rows">
      <li v-for="store in props.stores" :key="store.id">
        <button type="button" class="row" @click="emit('edit', store)">
          <StoreIcon :icon-key="store.iconKey" />
          <span class="row-name">{{ store.name }}</span>
          <span v-if="props.referencedIds" class="row-usage">
            {{
              isStoreInUse(store.id, props.referencedIds) ? "使用中" : "未使用"
            }}
          </span>
        </button>
      </li>
    </ul>
    <p v-else-if="props.stores" class="empty">購入先なし</p>
    <Teleport defer to="#app-footer-action">
      <button
        type="button"
        class="add"
        :class="{ 'add-unavailable': addUnavailableReason !== undefined }"
        :aria-disabled="addUnavailableReason !== undefined ? 'true' : undefined"
        @click="add"
      >
        <Plus :size="24" aria-hidden="true" />
        購入先
      </button>
    </Teleport>
  </main>
</template>

<style scoped>
.stores {
  display: flex;
  flex-direction: column;

  /* 最後の行が右下の「＋ 購入先」に隠れないよう、その高さの分を空ける。 */
  padding: 0 var(--space-4) calc(var(--button-h) + var(--space-8));
}

.top {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: 56px;
  margin: 0 calc(-1 * var(--space-2)) var(--space-3);
  padding: var(--space-5) 0 var(--space-1);
}

.icon-button {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.icon-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.title {
  margin: 0;
  font: var(--text-list-name);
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
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}

.row-usage {
  flex-shrink: 0;
  font: var(--text-caption);
  color: var(--color-text-secondary);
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
