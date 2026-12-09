<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import { currentToast, dismissToast, toastLayer } from "./toast";

const props = defineProps<{
  /** 0 は画面の下部。モーダルの中に置くときは、そのモーダルの層の番号。 */
  layer: number;
  /** 下部を覆うモーダル（シート）の中では、操作を隠さないよう画面の上に出す。 */
  placement?: "bottom" | "top";
}>();

const active = computed(() => props.layer === toastLayer.value);

// 下部のトーストは画面の中身に重なるので、呼び出し側がその高さを測れるようにする。
const box = useTemplateRef<HTMLElement>("box");
defineExpose({ box });

// 押したときに入力欄からフォーカスを移さない。移すと買い物画面の候補が閉じて、押す前にトーストの位置がずれる。
function runAction(): void {
  const toast = currentToast.value;
  if (!toast?.action) return;
  dismissToast(toast.id);
  toast.action.run();
}
</script>

<template>
  <div
    v-if="active"
    class="toast-region"
    :class="{
      'toast-region-modal': props.layer > 0,
      'toast-region-top': props.placement === 'top',
    }"
    role="status"
  >
    <div v-if="currentToast" :key="currentToast.id" ref="box" class="toast">
      <span class="toast-message">{{ currentToast.message }}</span>
      <button
        v-if="currentToast.action"
        type="button"
        class="toast-action"
        @mousedown.prevent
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

.toast-region-modal {
  position: fixed;
  inset: auto var(--space-4) max(var(--space-4), env(safe-area-inset-bottom));
  padding-bottom: 0;
}

.toast-region-top {
  inset: max(var(--space-4), env(safe-area-inset-top)) var(--space-4) auto;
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
