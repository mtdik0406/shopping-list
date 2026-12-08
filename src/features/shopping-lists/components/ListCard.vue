<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import { computed } from "vue";
import type { ListProgress } from "../domain/list";
import StoreIcon from "@/shared/components/StoreIcon.vue";

const props = defineProps<{
  name: string;
  storeName: string;
  iconKey: string | null;
  /** 商品を読み込むまでは undefined。 */
  progress: ListProgress | undefined;
  /** 履歴の行は進捗バーと残りの数を出さない（ui.md S-10）。 */
  history?: boolean;
  /** 送れていない購入チェックがある（ui.md S-10）。 */
  unsent?: boolean | undefined;
}>();

const emit = defineEmits<{ open: [] }>();

const percent = computed(() =>
  props.progress && props.progress.total > 0
    ? `${String((props.progress.purchased / props.progress.total) * 100)}%`
    : "0%",
);
</script>

<template>
  <button type="button" class="list-card" @click="emit('open')">
    <StoreIcon :icon-key="props.iconKey" />
    <span class="list-card-body">
      <span class="list-card-name">{{ props.name }}</span>
      <span class="list-card-sub">
        {{ props.storeName
        }}<template v-if="props.progress">
          · {{ props.progress.purchased }}/{{
            props.progress.total
          }}
          品</template
        >
      </span>
      <span v-if="props.unsent" class="list-card-unsent">未送信あり</span>
      <span
        v-if="props.progress && !props.history"
        class="list-card-bar"
        role="img"
        :aria-label="`${String(props.progress.total)}品中${String(props.progress.purchased)}品をカゴに入れた`"
      >
        <span class="list-card-bar-fill" :style="{ width: percent }" />
      </span>
    </span>
    <span
      v-if="props.progress && !props.history"
      class="list-card-remaining"
      :aria-label="`あと${String(props.progress.remaining)}品`"
    >
      {{ props.progress.remaining }}
    </span>
    <ChevronRight :size="20" class="list-card-chevron" aria-hidden="true" />
  </button>
</template>

<style scoped>
.list-card-unsent {
  align-self: flex-start;
  padding: 0 var(--space-2);
  border-radius: var(--radius-full);
  background: var(--color-pending-soft);
  color: var(--color-on-pending);
  font: var(--text-caption);
  font-weight: 700;
}

.list-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: var(--row-min-h);
  padding: var(--space-4);
  border: 1px solid var(--color-separator);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
}

.list-card:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.list-card-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.list-card-name {
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}

.list-card-sub {
  font: var(--text-caption);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.list-card-bar {
  display: block;
  height: 6px;
  margin-top: var(--space-1);
  border-radius: var(--radius-full);
  background: var(--color-muted);
  overflow: hidden;
}

.list-card-bar-fill {
  display: block;
  height: 100%;
  background: var(--color-done);
  transition: width var(--dur-progress) ease-out;
}

.list-card-remaining {
  flex-shrink: 0;
  font: var(--text-number);
}

.list-card-chevron {
  flex-shrink: 0;
  color: var(--color-text-secondary);
}
</style>
