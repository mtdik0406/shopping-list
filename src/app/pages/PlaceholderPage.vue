<script setup lang="ts">
const props = defineProps<{ title?: string }>();
</script>

<template>
  <main class="placeholder">
    <h1 class="placeholder-title">{{ props.title ?? "買い物リスト" }}</h1>
    <p class="placeholder-text">準備中</p>
  </main>
</template>

<style scoped>
.placeholder {
  padding: var(--space-6) var(--space-4);
}

.placeholder-title {
  margin: 0 0 var(--space-2);
  font: var(--text-display);
  color: var(--color-text);
}

.placeholder-text {
  margin: 0;
  font: var(--text-body);
  color: var(--color-text-secondary);
}
</style>
