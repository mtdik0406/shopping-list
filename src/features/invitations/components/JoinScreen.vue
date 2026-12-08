<script setup lang="ts">
import { computed, ref } from "vue";
import { formatExpiry } from "./expiry";
import type { JoinScreen } from "../domain/invitation";
import { parseNickname } from "@/features/groups/domain/nickname";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import { nameTooLongMessage } from "@/shared/components/name-error";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  screen: JoinScreen | undefined;
  initialNickname: string;
}>();

const emit = defineEmits<{ join: [nickname: string]; leave: [] }>();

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
  if (parsed.value.ok) emit("join", nickname.value);
}

// 宛先のメールアドレスとグループの内容は示さない（FR-005、ui.md S-04）。
const reasons = {
  expired: "招待の期限が切れています。新しい招待を管理者に依頼してください",
  "other-group": "ほかのグループに所属しています",
  unreadable:
    "招待されたアカウントでログインしているか確かめてください。新しい招待を管理者に依頼してください",
} as const;
</script>

<template>
  <main class="join" :aria-busy="props.screen === undefined">
    <template v-if="props.screen?.type === 'joinable'">
      <h1 class="join-title">グループに参加</h1>
      <ErrorNotice :layer="0" />
      <form class="join-form" @submit.prevent="submit">
        <AppTextField
          v-model="nickname"
          label="呼び名"
          autocomplete="nickname"
          :error="lengthError"
        />
        <p class="join-text">{{ formatExpiry(props.screen.expiresAt) }}まで</p>
        <AppButton
          variant="primary"
          type="submit"
          :unavailable-reason="unavailableReason"
        >
          参加する
        </AppButton>
      </form>
    </template>
    <template v-else-if="props.screen?.type === 'unavailable'">
      <h1 class="join-title">この招待では参加できません</h1>
      <p class="join-text" role="alert">
        {{ reasons[props.screen.reason] }}
      </p>
      <AppButton variant="secondary" @click="emit('leave')">
        {{
          props.screen.reason === "other-group" ? "リスト一覧へ" : "ログアウト"
        }}
      </AppButton>
    </template>
  </main>
</template>

<style scoped>
.join {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  align-items: flex-start;
  padding: var(--space-8) var(--space-4);
}

.join-title {
  margin: 0;
  font: var(--text-display);
}

.join-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  align-items: flex-start;
  align-self: stretch;
}

.join-form > :first-child {
  align-self: stretch;
}

.join-text {
  margin: 0;
  font: var(--text-body);
}
</style>
