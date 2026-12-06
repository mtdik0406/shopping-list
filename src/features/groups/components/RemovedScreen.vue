<script setup lang="ts">
defineProps<{ busy: boolean; failed: boolean }>();
defineEmits<{ back: [] }>();
</script>

<template>
  <main class="removed">
    <h1 class="removed-title">グループから外れました</h1>
    <p v-if="failed" class="removed-error" role="alert">
      はじめに戻れませんでした
    </p>
    <button
      type="button"
      class="removed-button"
      :disabled="busy"
      @click="$emit('back')"
    >
      はじめに戻る
    </button>
  </main>
</template>

<style scoped>
.removed {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-8) var(--space-4);
}

.removed-title {
  margin: 0;
  font: var(--text-display);
}

.removed-error {
  margin: 0;
  font: var(--text-body);
  color: var(--color-danger);
}

.removed-button {
  min-height: 52px;
  border: 0;
  border-radius: var(--radius-md);
  background: var(--color-action);
  color: var(--color-on-action);
  font: var(--text-button);
}

.removed-button:disabled {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
}
</style>
