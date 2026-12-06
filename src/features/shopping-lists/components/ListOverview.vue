<script setup lang="ts">
import { Plus } from "@lucide/vue";
import ListCard from "./ListCard.vue";
import type { ListId, ListProgress } from "../domain/list";
import AppButton from "@/shared/components/AppButton.vue";
import { showToast } from "@/shared/components/toast";
import {
  type CalendarDate,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";

export interface ListCardView {
  readonly id: ListId;
  readonly name: string;
  readonly storeName: string;
  readonly iconKey: string | null;
  readonly progress: ListProgress | undefined;
}

const props = defineProps<{
  today: CalendarDate;
  /** 読み込むまでは undefined。 */
  lists: readonly ListCardView[] | undefined;
  failed: boolean;
}>();

const emit = defineEmits<{ open: [id: ListId]; create: []; reload: [] }>();

// AppButton と同じく、押せないときも押下を受けて理由を出す（ui.md 第7章）。
function create() {
  if (props.failed) {
    showToast("リストを読み込めていません");
    return;
  }
  emit("create");
}
</script>

<template>
  <main class="list-overview">
    <p class="list-overview-date">{{ formatCalendarDate(props.today) }}</p>
    <h1 class="list-overview-title">買い物リスト</h1>
    <div v-if="props.failed" class="list-overview-failed">
      <p class="list-overview-empty">読み込めませんでした</p>
      <AppButton variant="secondary" @click="emit('reload')">
        再読み込み
      </AppButton>
    </div>
    <ul v-else-if="props.lists?.length" class="list-overview-cards">
      <li v-for="list in props.lists" :key="list.id">
        <ListCard
          :name="list.name"
          :store-name="list.storeName"
          :icon-key="list.iconKey"
          :progress="list.progress"
          @open="emit('open', list.id)"
        />
      </li>
    </ul>
    <p v-else-if="props.lists" class="list-overview-empty">
      利用中のリストなし
    </p>
    <Teleport defer to="#app-footer-action">
      <button
        type="button"
        class="list-overview-create"
        :class="{ 'list-overview-create-unavailable': props.failed }"
        :aria-disabled="props.failed ? 'true' : undefined"
        @click="create"
      >
        <Plus :size="24" aria-hidden="true" />
        リスト
      </button>
    </Teleport>
  </main>
</template>

<style scoped>
.list-overview {
  display: flex;
  flex-direction: column;

  /* 最後のカードが右下の「＋ リスト」に隠れないよう、その高さの分を空ける。 */
  padding: var(--space-6) var(--space-4) calc(var(--button-h) + var(--space-8));
}

.list-overview-date {
  margin: 0;
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.list-overview-title {
  margin: 0 0 var(--space-5);
  font: var(--text-display);
}

.list-overview-cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.list-overview-empty {
  margin: var(--space-8) 0;
  font: var(--text-list-name);
  color: var(--color-text-secondary);
  text-align: center;
}

.list-overview-failed {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  align-items: center;
}

.list-overview-create {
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

.list-overview-create-unavailable {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
  cursor: not-allowed;
}

.list-overview-create:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
