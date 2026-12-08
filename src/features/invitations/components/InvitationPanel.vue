<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { formatExpiry } from "./expiry";
import {
  type InvitationId,
  type InvitationPanel,
  type InviteeEmailError,
  parseInviteeEmail,
} from "../domain/invitation";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";

const props = defineProps<{
  panel: InvitationPanel;
  /** 自分のアドレスは宛先にできない（FR-004）。 */
  ownEmail: string | null;
}>();

const emit = defineEmits<{
  create: [email: string];
  sendMail: [];
  copyLink: [];
  revoke: [id: InvitationId];
}>();

const input = ref("");
const parsed = computed(() => parseInviteeEmail(input.value, props.ownEmail));

function message(error: InviteeEmailError): string {
  switch (error.code) {
    case "email-empty":
      return "メールアドレスを入れてください";
    case "email-invalid":
      return "メールアドレスの形ではありません";
    case "email-too-long":
      return `${String(error.max)}文字以内`;
    case "email-own":
      return "自分のアドレスは指定できません";
  }
}

function showsUnderField(error: InviteeEmailError): boolean {
  return error.code === "email-too-long" || error.code === "email-own";
}

const fieldError = computed(() =>
  !parsed.value.ok && showsUnderField(parsed.value.error)
    ? message(parsed.value.error)
    : undefined,
);
const unavailableReason = computed(() =>
  parsed.value.ok ? undefined : message(parsed.value.error),
);

const confirming = ref(false);
const confirmedEmail = ref("");
function submit() {
  if (!parsed.value.ok) return;
  confirmedEmail.value = parsed.value.value;
  confirming.value = true;
}

function create() {
  emit("create", confirmedEmail.value);
}

// 作成できて有効な招待が出たときだけ入力を消す。失敗したときは入れ直さずに済むよう残す。
watch(
  () => props.panel.type,
  (type) => {
    if (type === "active") input.value = "";
  },
);

// 確認中に別の画面で招待が変わっても、確認を開いたときの招待だけを取り消す（AC-03 の補足4）。
const revoking = ref(false);
const revokingId = ref<InvitationId | null>(null);
function askRevoke(id: InvitationId) {
  revokingId.value = id;
  revoking.value = true;
}
function revoke() {
  if (revokingId.value !== null) emit("revoke", revokingId.value);
}
</script>

<template>
  <section v-if="props.panel.type !== 'hidden'" class="invitation">
    <h2 class="invitation-title">招待</h2>
    <form
      v-if="props.panel.type === 'can-invite'"
      class="invitation-form"
      @submit.prevent="submit"
    >
      <AppTextField
        v-model="input"
        type="email"
        label="宛先のメールアドレス"
        autocomplete="email"
        :error="fieldError"
      />
      <AppButton
        variant="primary"
        type="submit"
        :unavailable-reason="unavailableReason"
      >
        招待する
      </AppButton>
    </form>
    <div v-else class="invitation-active">
      <p class="invitation-email">{{ props.panel.inviteeEmail }}</p>
      <p class="invitation-expiry">
        <b class="invitation-expiry-time">{{
          formatExpiry(props.panel.expiresAt)
        }}</b>まで有効
      </p>
      <div class="invitation-actions">
        <AppButton variant="primary" @click="emit('sendMail')">
          メールで送る
        </AppButton>
        <AppButton variant="secondary" @click="emit('copyLink')">
          リンクをコピー
        </AppButton>
        <AppButton
          variant="secondary"
          @click="props.panel.type === 'active' && askRevoke(props.panel.id)"
        >
          取消
        </AppButton>
      </div>
    </div>
    <ConfirmDialog
      v-model:open="confirming"
      title="この宛先に招待しますか"
      :message="confirmedEmail"
      confirm-label="招待する"
      @confirm="create"
    />
    <ConfirmDialog
      v-model:open="revoking"
      title="招待を取り消しますか"
      confirm-label="取り消す"
      danger
      @confirm="revoke"
    />
  </section>
</template>

<style scoped>
.invitation {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.invitation-title {
  margin: 0;
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.invitation-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
}

.invitation-form > :first-child {
  align-self: stretch;
}

.invitation-active {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.invitation-email {
  margin: 0;
  font: var(--text-body);
  overflow-wrap: anywhere;
}

.invitation-expiry {
  margin: 0;
  font: var(--text-body);
}

.invitation-expiry-time {
  font: var(--text-list-name);
}

.invitation-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
