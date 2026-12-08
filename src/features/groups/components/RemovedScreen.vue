<script setup lang="ts">
import AppButton from "@/shared/components/AppButton.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

defineEmits<{ back: [] }>();
</script>

<template>
  <main class="removed">
    <h1 class="removed-title">グループから外れました</h1>
    <ErrorNotice :layer="0" />
    <AppButton variant="primary" @click="$emit('back')">
      はじめに戻る
    </AppButton>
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
</style>
