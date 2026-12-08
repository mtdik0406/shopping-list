<script setup lang="ts" generic="T extends UnreflectedCheck">
import { CircleAlert } from "@lucide/vue";
import { computed, ref, shallowRef } from "vue";
import type { UnreflectedCheck } from "../domain/unreflected";
import BottomSheet from "@/shared/components/BottomSheet.vue";

const props = defineProps<{
  checks: readonly T[];
  /** unknown：前の起動のチェックで、反映されたかを確かめられない（ui.md 6.1「不明」）。 */
  kind?: "unreflected" | "unknown";
}>();

const emit = defineEmits<{
  acknowledge: [checks: readonly T[]];
}>();

const title = computed(() =>
  props.kind === "unknown" ? "反映を確かめられません" : "反映されていません",
);

const open = ref(false);
// 開いている間に増えたものは見ていないので、開いたときの一覧だけを示し、確認したものとする。
const shown = shallowRef<readonly T[]>([]);

function show() {
  shown.value = props.checks;
  open.value = true;
}

function onOpenChange(value: boolean) {
  open.value = value;
  if (!value) emit("acknowledge", shown.value);
}

function reasonOf(check: UnreflectedCheck): string {
  if (props.kind === "unknown")
    return `『${check.listName}』 チェックし直してください`;
  switch (check.reason) {
    case "closed":
      return `『${check.listName}』は終了済み`;
    case "deleted":
      return `『${check.listName}』は削除済み`;
    case "unknown":
    case null:
      return `『${check.listName}』`;
  }
}
</script>

<!-- ui.md 6.1「反映されていません」「不明」。確認するまで出し続ける。 -->
<template>
  <div v-if="props.checks.length > 0" class="unreflected" role="status">
    <CircleAlert :size="20" aria-hidden="true" />
    <span class="unreflected-text">
      {{ props.checks.length }}件 {{ title }}
    </span>
    <button type="button" class="unreflected-button" @click="show">確認</button>
  </div>
  <BottomSheet :open="open" :title="title" @update:open="onOpenChange">
    <ul class="unreflected-items">
      <li v-for="(check, index) in shown" :key="index" class="unreflected-item">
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
