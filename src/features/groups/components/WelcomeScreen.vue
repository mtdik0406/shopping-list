<script setup lang="ts">
import { computed, ref } from "vue";
import { parseNickname } from "../domain/nickname";

const props = defineProps<{
  initialNickname: string;
  busy: boolean;
  failed: boolean;
}>();
const emit = defineEmits<{ create: [nickname: string] }>();

const nickname = ref(props.initialNickname);
const parsed = computed(() => parseNickname(nickname.value));
const lengthError = computed(() =>
  !parsed.value.ok && parsed.value.error.code === "name-too-long"
    ? `${String(parsed.value.error.max)}文字以内（いま${String(parsed.value.error.length)}文字）`
    : null,
);

function submit() {
  if (parsed.value.ok && !props.busy) emit("create", nickname.value);
}
</script>

<template>
  <main class="welcome">
    <h1 class="welcome-title">はじめに</h1>
    <form class="welcome-form" @submit.prevent="submit">
      <label class="welcome-label" for="welcome-nickname">呼び名</label>
      <input
        id="welcome-nickname"
        v-model="nickname"
        class="welcome-input"
        type="text"
        autocomplete="nickname"
        :aria-invalid="lengthError !== null"
        :aria-describedby="lengthError ? 'welcome-nickname-error' : undefined"
      />
      <p
        v-if="lengthError"
        id="welcome-nickname-error"
        class="welcome-error"
        role="alert"
      >
        {{ lengthError }}
      </p>
      <p v-if="failed" class="welcome-error" role="alert">
        グループを作成できませんでした
      </p>
      <button
        type="submit"
        class="welcome-button"
        :disabled="!parsed.ok || busy"
      >
        グループを作成
      </button>
    </form>
  </main>
</template>

<style scoped>
.welcome {
  padding: var(--space-8) var(--space-4);
}

.welcome-title {
  margin: 0 0 var(--space-5);
  font: var(--text-display);
}

.welcome-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.welcome-label {
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.welcome-input {
  min-height: 48px;
  padding: 0 var(--space-3);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-body);
}

.welcome-error {
  margin: 0;
  font: var(--text-caption);
  color: var(--color-danger);
}

.welcome-button {
  min-height: 52px;
  margin-top: var(--space-3);
  border: 0;
  border-radius: var(--radius-md);
  background: var(--color-action);
  color: var(--color-on-action);
  font: var(--text-button);
}

.welcome-button:disabled {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
}
</style>
