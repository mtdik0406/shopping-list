<script setup lang="ts">
import { ArrowUp, Plus, X } from "@lucide/vue";
import { computed, ref, useId, useTemplateRef } from "vue";
import type { ListItem } from "../domain/item";
import {
  quickAddCandidates,
  type StapleChoice,
  staplesOfStore,
  usualQuantityOf,
} from "../domain/quick-add";
import { showsUsualQuantity } from "@/features/staples/domain/usual-quantity";
import type { StoreId } from "@/features/stores/domain/store";
import { showToast } from "@/shared/components/toast";
import { isBlankName } from "@/shared/domain/name-policy";

const text = defineModel<string>("text", { required: true });

const props = defineProps<{
  storeId: StoreId;
  storeName: string;
  staples: readonly StapleChoice[];
  items: readonly ListItem[];
  /** 追加を送り、まだリストに届いていない商品の名前（正規化後）。 */
  sentKeys?: ReadonlySet<string> | undefined;
  /** 追加できなかった理由。入力欄の上に出す。 */
  error?: string | undefined;
  /** 追加できない理由（オフラインなど）。入力欄と↑を灰色にし、押すと理由を出す（ui.md 6.2）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{ add: [name: string, quantity: number | null] }>();

const root = useTemplateRef<HTMLElement>("root");
const panelId = useId();
const panelOpen = ref(false);

const typed = computed(() => !isBlankName(text.value));
const candidates = computed(() =>
  quickAddCandidates(
    props.staples,
    props.storeId,
    props.items,
    text.value,
    props.sentKeys,
  ),
);
const hasStaples = computed(
  () => staplesOfStore(props.staples, props.storeId).length > 0,
);
const showPanel = computed(
  () =>
    props.unavailableReason === undefined &&
    panelOpen.value &&
    (hasStaples.value || typed.value),
);

function explainUnavailable(): boolean {
  if (props.unavailableReason === undefined) return false;
  showToast(props.unavailableReason);
  return true;
}

function label(staple: StapleChoice) {
  return showsUsualQuantity(staple.usualQty)
    ? `${staple.name} ×${String(staple.usualQty)}`
    : staple.name;
}

// Enter はフォームの送信で受ける。日本語の変換を確定する Enter はフォームを送信しないので、追加しない（ui.md S-12）。
function submit() {
  if (explainUnavailable()) return;
  if (typed.value)
    emit(
      "add",
      text.value,
      usualQuantityOf(props.staples, props.storeId, text.value),
    );
}

function onFocusout(event: FocusEvent) {
  const next = event.relatedTarget;
  if (!(next instanceof Node) || !root.value?.contains(next))
    panelOpen.value = false;
}
</script>

<template>
  <div ref="root" class="quick-add" @focusout="onFocusout">
    <section
      v-if="showPanel"
      :id="panelId"
      class="panel"
      :aria-label="`${props.storeName}の定番`"
    >
      <div class="panel-head">
        <span>{{ props.storeName }}の定番</span>
        <button
          type="button"
          class="icon-button"
          aria-label="候補を閉じる"
          @mousedown.prevent
          @click="panelOpen = false"
        >
          <X :size="20" aria-hidden="true" />
        </button>
      </div>
      <div v-if="candidates.length > 0" class="chips">
        <!-- 押しても入力欄からフォーカスを外さず、続けて選べるようにする。 -->
        <button
          v-for="staple in candidates"
          :key="`${staple.storeId}/${staple.name}`"
          type="button"
          class="chip"
          @mousedown.prevent
          @click="emit('add', staple.name, staple.usualQty)"
        >
          <Plus :size="18" aria-hidden="true" />
          {{ label(staple) }}
        </button>
      </div>
      <p v-else class="panel-note">
        {{ typed ? "一致なし。↑で追加" : "定番はすべてリストにあります" }}
      </p>
    </section>
    <p v-if="props.error" class="error" role="alert">{{ props.error }}</p>
    <form
      class="bar"
      :class="{ 'bar-unavailable': props.unavailableReason !== undefined }"
      @submit.prevent="submit"
    >
      <input
        v-model="text"
        class="input"
        :readonly="props.unavailableReason !== undefined"
        :aria-disabled="
          props.unavailableReason !== undefined ? 'true' : undefined
        "
        aria-label="商品を追加"
        placeholder="商品を追加"
        enterkeyhint="done"
        autocomplete="off"
        :aria-controls="showPanel ? panelId : undefined"
        :aria-expanded="showPanel"
        @focus="panelOpen = true"
        @click="explainUnavailable"
        @input="panelOpen = true"
        @keydown.esc="panelOpen = false"
      />
      <button
        type="submit"
        class="send"
        aria-label="追加"
        :disabled="!typed && props.unavailableReason === undefined"
        :aria-disabled="
          props.unavailableReason !== undefined ? 'true' : undefined
        "
        @mousedown.prevent
      >
        <ArrowUp :size="22" aria-hidden="true" />
      </button>
    </form>
  </div>
</template>

<style scoped>
/*
 * 置く先の高さが足りないときは、候補パネル（スクロールできる）を縮める。
 * それでも足りないときは、入力欄を下端に残し、上の部分をはみ出させる。
 */
.quick-add {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-height: 0;
  border-top: 1px solid var(--color-separator);
  background: var(--color-surface);
}

.panel {
  max-height: 236px;
  padding: var(--space-1) var(--space-3) var(--space-2);
  border-bottom: 1px solid var(--color-separator);
  overflow-y: auto;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: var(--space-1);
  font: var(--text-label);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.icon-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  max-width: 100%;
  min-height: var(--tap-min);
  padding: 0 var(--space-4) 0 var(--space-3);
  border: 1.5px solid var(--color-action);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-button);
  overflow-wrap: anywhere;
  cursor: pointer;
}

.chip:active {
  background: var(--color-muted);
}

.panel-note {
  margin: var(--space-1) var(--space-1) 0;
  font: var(--text-caption);
  color: var(--color-text-secondary);
}

.error {
  margin: 0;
  padding: var(--space-2) var(--space-4);
  background: var(--color-danger-soft);
  color: var(--color-on-danger-soft);
  font: var(--text-label);
  font-weight: 700;
}

.bar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-2) var(--space-3) var(--space-4);
}

/* 入力欄の既定の幅で、狭い画面の横幅を広げないよう、幅は残りの分だけにする。 */
.input {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  min-height: var(--button-h);
  padding: 0 var(--space-4);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-bg);
  color: var(--color-text);

  /* 16px 未満だと iOS が入力時に拡大する（ui.md 第8章）。 */
  font: var(--text-body);
}

.input:focus {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
  background: var(--color-surface);
}

.send {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--button-h);
  height: var(--button-h);
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
  background: var(--color-action);
  color: var(--color-on-action);
  cursor: pointer;
}

.bar-unavailable .input {
  border-color: var(--color-disabled);
  background: var(--color-disabled);
  color: var(--color-on-disabled);
}

.send:disabled,
.bar-unavailable .send {
  background: var(--color-disabled);
  color: var(--color-on-disabled);
  cursor: default;
}

.icon-button:focus-visible,
.chip:focus-visible,
.send:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
