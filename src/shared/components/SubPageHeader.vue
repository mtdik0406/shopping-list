<script setup lang="ts">
import { ChevronLeft } from "@lucide/vue";

const props = defineProps<{ title: string; backLabel: string }>();
const emit = defineEmits<{ back: [] }>();
</script>

<template>
  <header class="sub-page-header">
    <button
      type="button"
      class="sub-page-back"
      :aria-label="props.backLabel"
      @click="emit('back')"
    >
      <ChevronLeft :size="24" aria-hidden="true" />
    </button>
    <h1 class="sub-page-title">{{ props.title }}</h1>
  </header>
</template>

<style scoped>
.sub-page-header {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: 56px;
  margin: 0 calc(-1 * var(--space-2));
  padding: var(--space-5) 0 var(--space-1);
}

.sub-page-back {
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

.sub-page-back:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.sub-page-title {
  flex: 1 1 auto;
  margin: 0;
  font: var(--text-list-name);
}
</style>
