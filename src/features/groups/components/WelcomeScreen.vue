<script setup lang="ts">
import { computed, ref } from "vue";
import { parseNickname } from "../domain/nickname";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";

const props = defineProps<{ initialNickname: string }>();
const emit = defineEmits<{ create: [nickname: string] }>();

const nickname = ref(props.initialNickname);
const parsed = computed(() => parseNickname(nickname.value));
const lengthError = computed(() =>
  !parsed.value.ok && parsed.value.error.code === "name-too-long"
    ? `${String(parsed.value.error.max)}文字以内（いま${String(parsed.value.error.length)}文字）`
    : undefined,
);
const unavailableReason = computed(() =>
  parsed.value.ok ? undefined : (lengthError.value ?? "呼び名を入れてください"),
);

function submit() {
  if (parsed.value.ok) emit("create", nickname.value);
}
</script>

<template>
  <main class="welcome">
    <h1 class="welcome-title">はじめに</h1>
    <form class="welcome-form" @submit.prevent="submit">
      <AppTextField
        v-model="nickname"
        label="呼び名"
        autocomplete="nickname"
        :error="lengthError"
      />
      <AppButton
        variant="primary"
        type="submit"
        :unavailable-reason="unavailableReason"
      >
        グループを作成
      </AppButton>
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
  gap: var(--space-5);
}
</style>
