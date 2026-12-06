<script setup lang="ts">
defineProps<{ busy: boolean; failed: boolean }>();
defineEmits<{ signIn: [] }>();
</script>

<template>
  <main class="login">
    <h1 class="login-title">買い物リスト</h1>
    <p v-if="failed" class="login-error" role="alert">
      ログインできませんでした
    </p>
    <button
      type="button"
      class="login-button"
      :disabled="busy"
      @click="$emit('signIn')"
    >
      Googleでログイン
    </button>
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

.login-error {
  margin: 0;
  font: var(--text-body);
  color: var(--color-danger);
}

.login-button {
  min-height: 52px;
  padding: 0 var(--space-5);
  border: 0;
  border-radius: var(--radius-md);
  background: var(--color-action);
  color: var(--color-on-action);
  font: var(--text-button);
}

.login-button:disabled {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
}
</style>
