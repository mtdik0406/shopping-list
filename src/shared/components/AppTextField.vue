<script setup lang="ts">
import { useId } from "vue";

defineOptions({ inheritAttrs: false });

const model = defineModel<string>({ required: true });

const props = defineProps<{
  label: string;
  /** 入力の誤り。domain の判定結果から作った文言を渡す。 */
  error?: string | undefined;
  type?: "text" | "email";
}>();

const id = useId();
const errorId = `${id}-error`;
</script>

<template>
  <div class="text-field">
    <label :for="id" class="text-field-label">
      <span>{{ props.label }}</span>
      <input
        :id="id"
        v-model="model"
        :type="props.type ?? 'text'"
        class="text-field-input"
        :aria-invalid="props.error ? 'true' : undefined"
        :aria-describedby="props.error ? errorId : undefined"
        v-bind="$attrs"
      />
    </label>
    <p v-if="props.error" :id="errorId" class="text-field-error">
      {{ props.error }}
    </p>
  </div>
</template>

<style scoped>
.text-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.text-field-label {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font: var(--text-label);
  color: var(--color-text);
}

/* 16px 未満だと iOS が入力時に拡大する（ui.md 第8章）。 */
.text-field-input {
  width: 100%;
  min-height: var(--button-h);
  padding: 0 var(--space-3);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-body);
}

.text-field-input:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.text-field-input[aria-invalid="true"] {
  border-color: var(--color-danger);
}

.text-field-error {
  margin: 0;
  font: var(--text-caption);
  color: var(--color-danger);
}
</style>
