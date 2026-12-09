<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import { useRouter } from "vue-router";

const router = useRouter();
</script>

<template>
  <div class="render-timing-link">
    <button
      type="button"
      class="render-timing-row"
      @click="router.push({ name: 'render-timing' })"
    >
      <span class="render-timing-label">画面反映の時間（開発用）</span>
      <ChevronRight :size="20" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.render-timing-link {
  margin-top: var(--space-5);
}

.render-timing-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  width: 100%;
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 1.5px dashed var(--color-border-strong);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-body);
  text-align: left;
  cursor: pointer;
}

.render-timing-row:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.render-timing-label {
  flex: 1 1 auto;
}
</style>
