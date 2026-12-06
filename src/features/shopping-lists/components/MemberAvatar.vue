<script setup lang="ts">
import { computed } from "vue";
import type { AssigneeLabel } from "../domain/assignee";
import { firstGrapheme } from "@/shared/utils/grapheme";

const props = defineProps<{ label: AssigneeLabel }>();

const name = computed(() =>
  props.label.type === "self"
    ? "自分"
    : props.label.type === "partner"
      ? props.label.nickname
      : "以前のメンバー",
);
</script>

<template>
  <span v-if="props.label.type === 'former'" class="former">
    以前のメンバー
  </span>
  <span
    v-else
    class="avatar"
    :class="`avatar-${props.label.type}`"
    role="img"
    :aria-label="`担当 ${name}`"
  >
    {{ props.label.type === "self" ? "自" : firstGrapheme(name) }}
  </span>
</template>

<style scoped>
.avatar {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 2rem;
  height: 2rem;
  border-radius: var(--radius-full);
  font: var(--text-label);
  font-weight: 700;
}

.avatar-self {
  background: var(--color-me-soft);
  color: var(--color-on-me-soft);
}

.avatar-partner {
  background: var(--color-partner-soft);
  color: var(--color-on-partner-soft);
}

.former {
  font: var(--text-caption);
  color: var(--color-text-secondary);
}
</style>
