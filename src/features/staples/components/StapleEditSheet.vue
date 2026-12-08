<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { checkStaple, type StapleId } from "../domain/staple";
import {
  DEFAULT_USUAL_QUANTITY,
  parseUsualQuantity,
  type UsualQuantity,
} from "../domain/usual-quantity";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import {
  duplicateNameMessage,
  nameTooLongMessage,
} from "@/shared/components/name-error";
import AppTextField from "@/shared/components/AppTextField.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import StoreChoice from "@/shared/components/StoreChoice.vue";

interface Staple {
  readonly id: StapleId;
  readonly storeId: StoreId;
  readonly name: string;
  readonly usualQty: UsualQuantity;
}

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  /** 重複を確かめる定番（グループのすべて）。 */
  staples: readonly Staple[];
  /** 追加なら null。 */
  editing: Staple | null;
  /** 追加のときに選んでおく購入先（表示中のお店）。 */
  defaultStoreId: StoreId | null;
  /** 保存・削除の処理中。 */
  busy?: boolean;
  /** 保存・削除を押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{
  save: [staple: { storeId: StoreId; name: string; usualQty: number }];
  delete: [stapleId: StapleId];
}>();

const name = ref("");
const usualQty = ref<number>(DEFAULT_USUAL_QUANTITY);
const storeId = ref<StoreId | null>(null);
const confirming = ref(false);

watch(
  open,
  (value) => {
    if (!value) return;
    name.value = props.editing?.name ?? "";
    usualQty.value = props.editing?.usualQty ?? DEFAULT_USUAL_QUANTITY;
    storeId.value = props.editing?.storeId ?? props.defaultStoreId;
    confirming.value = false;
  },
  { immediate: true },
);

const checked = computed(() =>
  storeId.value === null
    ? undefined
    : checkStaple(props.staples, props.editing?.id ?? null, {
        storeId: storeId.value,
        name: name.value,
        usualQty: usualQty.value,
      }),
);

const canDecrease = computed(() => parseUsualQuantity(usualQty.value - 1).ok);
const canIncrease = computed(() => parseUsualQuantity(usualQty.value + 1).ok);

const nameError = computed(() => {
  if (!checked.value || checked.value.ok) return undefined;
  const { error } = checked.value;
  if (error.code === "name-too-long") return nameTooLongMessage(error);
  if (error.code === "staple-duplicate")
    return duplicateNameMessage(error.name);
  return undefined;
});

const saveUnavailableReason = computed(() => {
  if (props.busy) return "処理中です";
  if (props.unavailableReason !== undefined) return props.unavailableReason;
  if (!checked.value) return "お店を選んでください";
  if (checked.value.ok) return undefined;
  return checked.value.error.code === "name-empty"
    ? "商品名を入力"
    : (nameError.value ?? "保存できません");
});
const deleteUnavailableReason = computed(() =>
  props.busy ? "処理中です" : props.unavailableReason,
);

function submit() {
  if (saveUnavailableReason.value !== undefined || !checked.value?.ok) return;
  emit("save", checked.value.value);
}

function confirmDelete() {
  if (deleteUnavailableReason.value === undefined && props.editing)
    emit("delete", props.editing.id);
}
</script>

<template>
  <BottomSheet
    v-model:open="open"
    :title="props.editing ? '定番を編集' : '定番を追加'"
  >
    <form v-if="open" class="staple-edit" @submit.prevent="submit">
      <AppTextField
        v-model="name"
        label="商品名"
        placeholder="例：牛乳"
        :error="nameError"
        autocomplete="off"
      />
      <div class="field" role="group" aria-label="いつもの数量">
        <span class="label" aria-hidden="true">いつもの数量</span>
        <div class="stepper">
          <button
            type="button"
            class="step"
            aria-label="数量を減らす"
            :disabled="!canDecrease"
            @click="usualQty--"
          >
            <Minus :size="22" aria-hidden="true" />
          </button>
          <span class="count" aria-live="polite">{{ usualQty }}</span>
          <button
            type="button"
            class="step"
            aria-label="数量を増やす"
            :disabled="!canIncrease"
            @click="usualQty++"
          >
            <Plus :size="22" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="field">
        <span class="label" aria-hidden="true">お店</span>
        <StoreChoice v-model="storeId" label="お店" :stores="props.stores" />
      </div>
      <div v-if="!confirming" class="actions">
        <AppButton
          variant="primary"
          type="submit"
          block
          :unavailable-reason="saveUnavailableReason"
        >
          {{ props.editing ? "保存" : "定番に追加" }}
        </AppButton>
        <AppButton
          v-if="props.editing"
          variant="ghost"
          block
          class="danger"
          :unavailable-reason="deleteUnavailableReason"
          @click="confirming = true"
        >
          定番から削除
        </AppButton>
      </div>
      <div
        v-else-if="props.editing"
        class="confirm"
        role="group"
        aria-label="削除の確認"
      >
        <p class="confirm-text">
          「{{
            props.editing.name
          }}」を定番から削除します。リストの商品は変わりません。
        </p>
        <div class="confirm-buttons">
          <AppButton variant="secondary" @click="confirming = false">
            やめる
          </AppButton>
          <AppButton
            variant="danger"
            :unavailable-reason="deleteUnavailableReason"
            @click="confirmDelete"
          >
            削除する
          </AppButton>
        </div>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.staple-edit {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.label {
  font: var(--text-label);
}

.stepper {
  display: flex;
  gap: var(--space-4);
  align-items: center;
}

.step {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--button-h);
  height: var(--button-h);
  padding: 0;
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
}

.step:disabled {
  border-color: var(--color-border-soft);
  color: var(--color-on-disabled);
  cursor: default;
}

.step:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.count {
  min-width: 2ch;
  font: var(--text-number);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.danger:not([aria-disabled="true"]) {
  color: var(--color-danger);
}

.confirm {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.confirm-text {
  margin: 0;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-on-danger-soft);
  font: var(--text-label);
}

.confirm-buttons {
  display: flex;
  gap: var(--space-2);
}

.confirm-buttons > * {
  flex: 1 1 0;
}
</style>
