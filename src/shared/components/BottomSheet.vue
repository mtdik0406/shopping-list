<script setup lang="ts">
import { X } from "@lucide/vue";
import { useId, useTemplateRef } from "vue";
import AppToast from "./AppToast.vue";
import ErrorNotice from "./ErrorNotice.vue";
import { useModalDialog } from "./modal-dialog";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{ title: string }>();

const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const { layer, onClose, dismiss } = useModalDialog(dialog, open);

const titleId = useId();
</script>

<template>
  <dialog
    ref="dialog"
    tabindex="-1"
    class="bottom-sheet"
    :aria-labelledby="titleId"
    @close="onClose"
  >
    <div class="bottom-sheet-header">
      <h2 :id="titleId" class="bottom-sheet-title">{{ props.title }}</h2>
      <button
        type="button"
        class="bottom-sheet-close"
        aria-label="閉じる"
        @click="dismiss"
      >
        <X :size="24" />
      </button>
    </div>
    <ErrorNotice v-if="layer > 0" :layer="layer" class="bottom-sheet-error" />
    <slot />
    <AppToast v-if="layer > 0" :layer="layer" placement="top" />
  </dialog>
</template>

<style scoped>
.bottom-sheet {
  width: 100%;
  max-width: 100%;
  max-height: 86dvh;
  margin: auto 0 0;
  padding: var(--space-2) var(--space-4)
    max(var(--space-5), env(safe-area-inset-bottom));
  border: 0;
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  background: var(--color-surface);
  color: var(--color-text);
  overflow-y: auto;
}

/* 開いたときに dialog 自体へ移すフォーカスは、操作の位置を示さないので枠を出さない。 */
.bottom-sheet:focus {
  outline: none;
}

.bottom-sheet::backdrop {
  background: var(--color-scrim);
}

.bottom-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.bottom-sheet-error {
  margin-bottom: var(--space-4);
}

.bottom-sheet-title {
  margin: 0;
  font: var(--text-list-name);
}

.bottom-sheet-close {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  margin-right: calc(-1 * var(--space-2));
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.bottom-sheet-close:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
