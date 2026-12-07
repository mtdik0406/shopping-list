<script setup lang="ts">
import { ShoppingBasket } from "@lucide/vue";
import { useId, useTemplateRef } from "vue";
import AppButton from "@/shared/components/AppButton.vue";
import AppToast from "@/shared/components/AppToast.vue";
import { useModalDialog } from "@/shared/components/modal-dialog";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{ purchased: number; remaining: number }>();

const emit = defineEmits<{ carryOver: [] }>();

const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const { layer, onClose } = useModalDialog(dialog, open);
const titleId = useId();
</script>

<!-- ui.md S-12「終えた直後」。 -->
<template>
  <dialog
    ref="dialog"
    tabindex="-1"
    class="finish-summary"
    :aria-labelledby="titleId"
    @close="onClose"
  >
    <ShoppingBasket
      class="finish-summary-art"
      :size="96"
      :stroke-width="1.4"
      aria-hidden="true"
    />
    <h2 :id="titleId" class="finish-summary-title">おつかれさまでした</h2>
    <p class="finish-summary-count">
      <b class="finish-summary-number">{{ props.purchased }}</b> 品
    </p>
    <div class="finish-summary-actions">
      <AppButton
        v-if="props.remaining > 0"
        variant="secondary"
        block
        @click="emit('carryOver')"
      >
        残り{{ props.remaining }}品を次のリストへ
      </AppButton>
      <AppButton variant="primary" block @click="open = false"
        >閉じる</AppButton
      >
    </div>
    <AppToast v-if="layer > 0" :layer="layer" />
  </dialog>
</template>

<style scoped>
.finish-summary {
  width: calc(100% - 2 * var(--space-5));
  max-width: 400px;
  padding: var(--space-6) var(--space-5) var(--space-5);
  border: 0;
  border-radius: var(--radius-xl);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: center;
}

.finish-summary:focus {
  outline: none;
}

.finish-summary::backdrop {
  background: var(--color-scrim);
}

.finish-summary-art {
  color: var(--color-done);
}

.finish-summary-title {
  margin: var(--space-3) 0 0;
  font: var(--text-list-name);
}

.finish-summary-count {
  margin: var(--space-2) 0 var(--space-5);
  font: var(--text-list-name);
}

.finish-summary-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.finish-summary-number {
  font: var(--text-number);
}
</style>
