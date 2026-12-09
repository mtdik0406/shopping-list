<script setup lang="ts">
import AppButton from "@/shared/components/AppButton.vue";

function reload() {
  window.location.reload();
}

const appName = __APP_NAME__;
</script>

<template>
  <main class="unavailable">
    <h1 class="unavailable-title">{{ appName }}</h1>
    <p class="unavailable-text" role="alert">読み込めませんでした</p>
    <AppButton variant="primary" @click="reload">再読み込み</AppButton>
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
</style>
