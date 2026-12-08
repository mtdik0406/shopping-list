<script setup lang="ts">
import { useId, useTemplateRef } from "vue";
import AppButton from "./AppButton.vue";
import AppToast from "./AppToast.vue";
import ErrorNotice from "./ErrorNotice.vue";
import { useModalDialog } from "./modal-dialog";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  title: string;
  /** 確認ダイアログに置ける説明は1文まで（ui.md 第2章）。 */
  message?: string | undefined;
  confirmLabel: string;
  cancelLabel?: string;
  /** 取り消せない操作の確認なら true（赤のボタン）。 */
  danger?: boolean;
}>();

const emit = defineEmits<{ confirm: [] }>();

const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const { layer, onClose, dismiss } = useModalDialog(dialog, open);

const titleId = useId();
const messageId = useId();

function confirm(): void {
  open.value = false;
  emit("confirm");
}
</script>

<template>
  <dialog
    ref="dialog"
    tabindex="-1"
    class="confirm-dialog"
    :aria-labelledby="titleId"
    :aria-describedby="props.message ? messageId : undefined"
    @close="onClose"
  >
    <h2 :id="titleId" class="confirm-dialog-title">{{ props.title }}</h2>
    <ErrorNotice v-if="layer > 0" :layer="layer" class="confirm-dialog-error" />
    <p v-if="props.message" :id="messageId" class="confirm-dialog-message">
      {{ props.message }}
    </p>
    <div class="confirm-dialog-actions">
      <AppButton
        :variant="props.danger ? 'danger' : 'primary'"
        block
        @click="confirm"
      >
        {{ props.confirmLabel }}
      </AppButton>
      <AppButton variant="secondary" block @click="dismiss">
        {{ props.cancelLabel ?? "キャンセル" }}
      </AppButton>
    </div>
    <AppToast v-if="layer > 0" :layer="layer" />
  </dialog>
</template>

<style scoped>
.confirm-dialog {
  width: calc(100% - 2 * var(--space-5));
  max-width: 400px;
  padding: var(--space-5);
  border: 0;
  border-radius: var(--radius-xl);
  background: var(--color-surface);
  color: var(--color-text);
}

/* 開いたときに dialog 自体へ移すフォーカスは、操作の位置を示さないので枠を出さない。 */
.confirm-dialog:focus {
  outline: none;
}

.confirm-dialog-error {
  margin-top: var(--space-3);
}

.confirm-dialog::backdrop {
  background: var(--color-scrim);
}

.confirm-dialog-title {
  margin: 0;
  font: var(--text-list-name);
}

.confirm-dialog-message {
  margin: var(--space-3) 0 0;
  font: var(--text-body);
  color: var(--color-text-secondary);
}

.confirm-dialog-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-5);
}
</style>
