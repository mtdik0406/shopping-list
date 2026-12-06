<script setup lang="ts">
function reload() {
  window.location.reload();
}
</script>

<template>
  <main class="unavailable">
    <h1 class="unavailable-title">買い物リスト</h1>
    <p class="unavailable-text" role="alert">読み込めませんでした</p>
    <button type="button" class="unavailable-button" @click="reload">
      再読み込み
    </button>
  </main>
</template>

<style scoped>
.unavailable {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-8) var(--space-4);
}

.unavailable-title {
  margin: 0;
  font: var(--text-display);
}

.unavailable-text {
  margin: 0;
  font: var(--text-body);
}

.unavailable-button {
  min-height: 52px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-button);
}
</style>
