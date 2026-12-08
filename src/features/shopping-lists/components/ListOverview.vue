<script setup lang="ts">
import { Plus } from "@lucide/vue";
import { computed } from "vue";
import ListCard from "./ListCard.vue";
import type { ListId, ListProgress, ListTab } from "../domain/list";
import AppButton from "@/shared/components/AppButton.vue";
import { showToast } from "@/shared/components/toast";
import {
  type CalendarDate,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

export interface ListCardView {
  readonly id: ListId;
  readonly name: string;
  readonly storeName: string;
  readonly iconKey: string | null;
  readonly progress: ListProgress | undefined;
  /** 送れていない購入チェックがある（ui.md S-10「未送信あり」）。 */
  readonly unsent?: boolean;
}

export interface HistoryMonthView {
  readonly year: number;
  readonly month: number;
  readonly lists: readonly ListCardView[];
}

const props = defineProps<{
  today: CalendarDate;
  tab: ListTab;
  /** 読み込むまでは undefined。 */
  lists: readonly ListCardView[] | undefined;
  history: readonly HistoryMonthView[] | undefined;
  failed: boolean;
}>();

const emit = defineEmits<{
  open: [id: ListId];
  create: [];
  reload: [];
  selectTab: [tab: ListTab];
}>();

const historyCount = computed(() =>
  props.history?.reduce((sum, month) => sum + month.lists.length, 0),
);

const tabs = computed(() => [
  { key: "active" as const, label: "利用中", count: props.lists?.length },
  { key: "closed" as const, label: "履歴", count: historyCount.value },
]);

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
    <ErrorNotice :layer="0" />
    <slot name="status" />
    <div class="list-overview-tabs" role="group" aria-label="リストの種類">
      <button
        v-for="item in tabs"
        :key="item.key"
        type="button"
        class="list-overview-tab"
        :class="{ 'list-overview-tab-on': item.key === props.tab }"
        :aria-pressed="item.key === props.tab"
        @click="emit('selectTab', item.key)"
      >
        {{
          item.count === undefined
            ? item.label
            : `${item.label} ${String(item.count)}`
        }}
      </button>
    </div>
    <div v-if="props.failed" class="list-overview-failed">
      <p class="list-overview-empty">読み込めませんでした</p>
      <AppButton variant="secondary" @click="emit('reload')">
        再読み込み
      </AppButton>
    </div>
    <template v-else-if="props.tab === 'closed'">
      <template v-if="props.history?.length">
        <section
          v-for="month in props.history"
          :key="`${String(month.year)}-${String(month.month)}`"
        >
          <h2 class="list-overview-month">
            {{ month.year }}年{{ month.month }}月
          </h2>
          <ul class="list-overview-cards">
            <li v-for="list in month.lists" :key="list.id">
              <ListCard
                :name="list.name"
                :store-name="list.storeName"
                :icon-key="list.iconKey"
                :progress="list.progress"
                history
                @open="emit('open', list.id)"
              />
            </li>
          </ul>
        </section>
      </template>
      <p v-else-if="props.history" class="list-overview-empty">履歴なし</p>
    </template>
    <ul v-else-if="props.lists?.length" class="list-overview-cards">
      <li v-for="list in props.lists" :key="list.id">
        <ListCard
          :name="list.name"
          :store-name="list.storeName"
          :icon-key="list.iconKey"
          :progress="list.progress"
          :unsent="list.unsent"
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

.list-overview-tabs {
  display: flex;
  gap: var(--space-1);
  margin: 0 0 var(--space-5);
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}

.list-overview-tab {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: var(--tap-min);
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font: var(--text-button);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.list-overview-tab:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.list-overview-tab-on {
  box-shadow: inset 0 0 0 2px var(--color-action);
  background: var(--color-surface);
  color: var(--color-text);
}

.list-overview-month {
  margin: var(--space-5) var(--space-1) var(--space-2);
  font: var(--text-label);
  font-weight: 700;
  color: var(--color-text-secondary);
}

section:first-of-type > .list-overview-month {
  margin-top: 0;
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
