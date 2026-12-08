<script setup lang="ts">
import AppButton from "@/shared/components/AppButton.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

defineEmits<{ signIn: [] }>();
</script>

<template>
  <main class="login">
    <h1 class="login-title">買い物リスト</h1>
    <ErrorNotice :layer="0" />
    <AppButton variant="primary" @click="$emit('signIn')">
      Googleでログイン
    </AppButton>
  </main>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-8) var(--space-4);
}

.login-title {
  margin: 0;
  font: var(--text-display);
}
</style>
