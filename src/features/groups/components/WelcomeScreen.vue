<script setup lang="ts">
import { computed, ref } from "vue";
import { parseNickname } from "../domain/nickname";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import { nameTooLongMessage } from "@/shared/components/name-error";
import ErrorBanner from "@/shared/components/ErrorBanner.vue";
import GroupDataLeftBanner from "./GroupDataLeftBanner.vue";

const props = defineProps<{
  initialNickname: string;
  /** 許可リストにいないため、作成が拒否された。 */
  notAllowed?: boolean;
  /** 抜けた・グループを削除した後に、端末に保存したグループの内容を消せていない。 */
  dataLeft?: boolean;
}>();
const emit = defineEmits<{ create: [nickname: string]; deleteAccount: [] }>();

const nickname = ref(props.initialNickname);
const parsed = computed(() => parseNickname(nickname.value));
const lengthError = computed(() =>
  !parsed.value.ok && parsed.value.error.code === "name-too-long"
    ? nameTooLongMessage(parsed.value.error)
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
    <ErrorBanner
      v-if="props.notAllowed"
      class="welcome-banner"
      title="このアカウントではグループを作成できません"
      description="招待を受けて参加してください"
    />
    <GroupDataLeftBanner v-if="props.dataLeft" class="welcome-banner" />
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
    <AppButton
      variant="ghost"
      class="welcome-delete"
      @click="emit('deleteAccount')"
    >
      アカウントを削除
    </AppButton>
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

.welcome-banner {
  margin-bottom: var(--space-5);
}

.welcome-delete {
  margin-top: var(--space-8);
}

.welcome-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
</style>
