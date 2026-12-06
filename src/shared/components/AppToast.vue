<script setup lang="ts">
import { onBeforeUnmount, watch } from "vue";
import { currentToast, dismissToast } from "./toast";

let timer: ReturnType<typeof setTimeout> | undefined;

function durationMs(token: "--dur-toast" | "--dur-toast-undo"): number {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .trim();
  const match = /^(\d+)ms$/.exec(value);
  if (!match?.[1]) throw new Error(`${token} が tokens.css にない`);
  return Number(match[1]);
}

watch(
  currentToast,
  (toast) => {
    clearTimeout(timer);
    if (!toast) return;
    const duration = durationMs(
      toast.action ? "--dur-toast-undo" : "--dur-toast",
    );
    timer = setTimeout(() => {
      dismissToast(toast.id);
    }, duration);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearTimeout(timer);
});

function runAction(): void {
  const toast = currentToast.value;
  if (!toast?.action) return;
  dismissToast(toast.id);
  toast.action.run();
}
</script>

<template>
  <div class="toast-region" role="status">
    <div v-if="currentToast" :key="currentToast.id" class="toast">
      <span class="toast-message">{{ currentToast.message }}</span>
      <button
        v-if="currentToast.action"
        type="button"
        class="toast-action"
        @click="runAction"
      >
        {{ currentToast.action.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.toast-region {
  position: absolute;
  inset: auto var(--space-4) 100%;
  padding-bottom: var(--space-2);
  pointer-events: none;
}

.toast {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-action);
  color: var(--color-on-action);
  font: var(--text-caption);
  pointer-events: auto;
}

.toast-message {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.toast-action {
  min-width: var(--tap-min);
  min-height: var(--tap-min);
  margin: calc(-1 * var(--space-2)) 0;
  padding: 0 var(--space-2);
  border: 0;
  background: transparent;
  color: var(--color-on-action);
  font: var(--text-button);
  text-decoration: underline;
  cursor: pointer;
}

.toast-action:focus-visible {
  outline: 2px solid var(--color-on-action);
  outline-offset: var(--focus-offset);
}
</style>
