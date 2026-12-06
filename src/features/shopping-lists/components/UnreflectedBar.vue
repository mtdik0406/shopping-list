<script setup lang="ts">
import { CircleAlert } from "@lucide/vue";
import { ref, watch } from "vue";
import type { UnreflectedCheck } from "../domain/unreflected";
import BottomSheet from "@/shared/components/BottomSheet.vue";

const props = defineProps<{ checks: readonly UnreflectedCheck[] }>();

const emit = defineEmits<{ acknowledge: [] }>();

const open = ref(false);

// シートで商品と理由を見たら、確認したものとする。
watch(open, (value, previous) => {
  if (previous && !value) emit("acknowledge");
});

function reasonOf(check: UnreflectedCheck): string {
  switch (check.reason) {
    case "closed":
      return `『${check.listName}』は終了済み`;
    case "deleted":
      return `『${check.listName}』は削除済み`;
    case "unknown":
      return `『${check.listName}』`;
  }
}
</script>

<!-- ui.md 6.1「反映されていません」。同じ起動の間に拒否されたチェックだけを出す（ADR 0016）。 -->
<template>
  <div v-if="props.checks.length > 0" class="unreflected" role="status">
    <CircleAlert :size="20" aria-hidden="true" />
    <span class="unreflected-text">
      {{ props.checks.length }}件 反映されていません
    </span>
    <button type="button" class="unreflected-button" @click="open = true">
      確認
    </button>
  </div>
  <BottomSheet v-model:open="open" title="反映されていません">
    <ul class="unreflected-items">
      <li
        v-for="(check, index) in props.checks"
        :key="index"
        class="unreflected-item"
      >
        <b class="unreflected-name">{{ check.itemName }}</b>
        <span class="unreflected-reason">{{ reasonOf(check) }}</span>
      </li>
    </ul>
  </BottomSheet>
</template>

<style scoped>
.unreflected {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--tap-min);
  margin-bottom: var(--space-2);
  padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-on-danger-soft);
  font: var(--text-button);
}

.unreflected-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.unreflected-button {
  flex: none;
  min-width: var(--tap-min);
  min-height: var(--tap-min);
  padding: var(--space-1) var(--space-3);
  border: 1.5px solid currentcolor;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: var(--text-button);
  cursor: pointer;
}

.unreflected-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.unreflected-items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.unreflected-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) 0;
  border-bottom: 1px solid var(--color-separator);
}

.unreflected-name {
  font: var(--text-body);
  font-weight: 700;
  overflow-wrap: anywhere;
}

.unreflected-reason {
  font: var(--text-caption);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}
</style>
