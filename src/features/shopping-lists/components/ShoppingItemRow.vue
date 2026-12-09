<script setup lang="ts">
import { Check } from "@lucide/vue";
import { computed, useTemplateRef, watch } from "vue";
import MemberAvatar from "./MemberAvatar.vue";
import type { AssigneeLabel } from "../domain/assignee";
import type { ListItem } from "../domain/item";
import { showsQuantity } from "../domain/quantity";

const props = defineProps<{
  item: ListItem;
  /** 「すべて」のときだけ渡す（ui.md S-12）。 */
  assignee?: AssigneeLabel | undefined;
  /** 終了済みのリスト。チェックを変えられない。本文は押せる（定番に登録するため、ui.md S-14）。 */
  locked: boolean;
  /** サーバーに送れていないチェック（ui.md 6.1「未送信」）。 */
  unsent?: boolean;
  /** 追加・合算した行を光らせる。値が変わるたびに光らせ直す。 */
  flash?: number | undefined;
}>();

const emit = defineEmits<{ toggle: []; open: []; flashed: [] }>();

// 光らせる行が画面の外にあれば、見える位置まで動かす。
// 同時に出るトーストの高さは、次の描画で測られて余白に入るので、その後の描画の前に動かす。
const row = useTemplateRef("row");
watch(
  () => props.flash,
  (seq) => {
    if (seq === undefined) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        row.value?.scrollIntoView({ block: "nearest" });
      });
    });
  },
  { immediate: true },
);

// 読み上げは「牛乳、2つ、未購入。購入済みにする」。数量1は読まない（ui.md 第8章）。
const checkLabel = computed(() =>
  [
    props.item.name,
    ...(showsQuantity(props.item.quantity)
      ? [`${String(props.item.quantity)}つ`]
      : []),
    props.item.purchased ? "購入済み。未購入に戻す" : "未購入。購入済みにする",
  ].join("、"),
);
</script>

<template>
  <li ref="row" class="row" :class="{ 'row-done': props.item.purchased }">
    <button
      type="button"
      class="check"
      :aria-pressed="props.item.purchased"
      :aria-label="checkLabel"
      :disabled="props.locked"
      @click="emit('toggle')"
    >
      <span class="check-box">
        <Check
          v-if="props.item.purchased"
          :size="20"
          :stroke-width="3"
          aria-hidden="true"
        />
      </span>
    </button>
    <button type="button" class="body" @click="emit('open')">
      <span class="name">{{ props.item.name }}</span>
      <span v-if="props.assignee || props.unsent" class="meta">
        <MemberAvatar v-if="props.assignee" :label="props.assignee" />
        <span v-if="props.unsent" class="unsent">未送信</span>
      </span>
    </button>
    <span
      v-if="showsQuantity(props.item.quantity)"
      class="quantity"
      aria-hidden="true"
    >
      ×{{ props.item.quantity }}
    </span>
    <span
      v-if="props.flash !== undefined"
      :key="props.flash"
      class="flash"
      aria-hidden="true"
      @animationend="emit('flashed')"
    />
  </li>
</template>

<style scoped>
.row {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  min-height: var(--row-min-h);
  border: 1px solid var(--color-separator);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  scroll-margin-top: calc(var(--row-scroll-margin-top, 0px) + var(--space-2));
  scroll-margin-bottom: calc(var(--app-footer-cover, 0px) + var(--space-2));
}

.row-done {
  background: var(--color-done-row);
}

.check {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--check-hit);
  height: 60px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  cursor: pointer;
}

.check:disabled {
  cursor: default;
}

.check:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.check-box {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 2px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-on-action);
}

.row-done .check-box {
  border-color: var(--color-done);
  background: var(--color-done);
  animation: check-pop var(--dur-check-pop) ease-out;
}

@keyframes check-pop {
  50% {
    transform: scale(1.15);
  }
}

.body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--space-1);
  align-items: flex-start;
  align-self: stretch;
  justify-content: center;
  min-width: 0;
  padding: var(--space-2) var(--space-3) var(--space-2) 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

/* 本文のボタンは左の余白がなく、内側に枠を描くと品名に重なるので、行の枠線の上に描く。
   行の外側に描くと、上に固定した領域に隠れる。 */
.body:focus-visible {
  outline: none;
}

.row:has(> .body:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.flash {
  position: absolute;
  z-index: -1;
  inset: 0;
  border-radius: inherit;
  background: var(--color-done-soft);
  opacity: 0;
  pointer-events: none;
  animation: row-flash var(--dur-row-flash) ease-out;
}

@keyframes row-flash {
  0%,
  30% {
    opacity: 1;
  }
}

.name {
  font: var(--text-item);
  overflow-wrap: anywhere;
}

.unsent {
  padding: 0 var(--space-2);
  border-radius: var(--radius-full);
  background: var(--color-pending-soft);
  color: var(--color-on-pending);
  font: var(--text-caption);
  font-weight: 700;
}

.row-done .name {
  color: var(--color-text-secondary);
}

.meta {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.quantity {
  flex: none;
  margin-right: var(--space-3);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-full);
  background: var(--color-done-soft);
  color: var(--color-on-done-soft);
  font: var(--text-list-name);
  font-variant-numeric: tabular-nums;
}

.row-done .quantity {
  background: var(--color-disabled);
  color: var(--color-offline);
}
</style>
