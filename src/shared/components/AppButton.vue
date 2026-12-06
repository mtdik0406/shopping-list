<script setup lang="ts">
import { showToast } from "./toast";

const props = defineProps<{
  variant: "primary" | "secondary" | "danger" | "ghost";
  type?: "button" | "submit";
  /** 横幅いっぱいにする。シート・ダイアログ内と「買い物を終える」だけで使う（ui.md 第2章）。 */
  block?: boolean;
  /** 押せない理由。指定すると灰色になり、押すと理由をトーストで出す。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{ click: [event: MouseEvent] }>();

// disabled 属性は押下を受けないので使わない（ui.md 第7章 AppButton）。
function onClick(event: MouseEvent): void {
  if (props.unavailableReason !== undefined) {
    event.preventDefault();
    showToast(props.unavailableReason);
    return;
  }
  emit("click", event);
}
</script>

<template>
  <button
    :type="props.type ?? 'button'"
    class="app-button"
    :class="[
      `app-button-${props.variant}`,
      {
        'app-button-block': props.block,
        'app-button-unavailable': props.unavailableReason !== undefined,
      },
    ]"
    :aria-disabled="props.unavailableReason !== undefined ? 'true' : undefined"
    @click="onClick"
  >
    <slot />
  </button>
</template>

<style scoped>
.app-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-width: var(--tap-min);
  min-height: var(--button-h);
  padding: var(--space-2) var(--space-5);
  border: 1.5px solid transparent;
  border-radius: var(--radius-md);
  font: var(--text-button);
  text-align: center;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.app-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.app-button-block {
  display: flex;
  width: 100%;
}

.app-button-primary {
  background: var(--color-action);
  color: var(--color-on-action);
}

.app-button-primary:active {
  background: var(--color-action-pressed);
}

.app-button-secondary {
  border-color: var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
}

.app-button-danger {
  background: var(--color-danger);
  color: var(--color-on-action);
}

.app-button-ghost {
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-3);
  background: transparent;
  color: var(--color-text);
}

.app-button-unavailable,
.app-button-unavailable:active {
  border-color: transparent;
  background: var(--color-disabled);
  color: var(--color-on-disabled);
  cursor: not-allowed;
}
</style>
