<script setup lang="ts">
import { computed, ref, watch } from "vue";
import DateChooser from "./DateChooser.vue";
import { isSelectablePurchaseDate, resolveListName } from "../domain/list";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import StoreChoice from "@/shared/components/StoreChoice.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import {
  type CalendarDate,
  formatCalendarDate,
  nextDay,
} from "@/shared/utils/calendar-date";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  today: CalendarDate;
}>();

const emit = defineEmits<{
  create: [
    list: { storeId: StoreId; name: string; purchaseDate: CalendarDate },
  ];
  addStore: [];
}>();

/** 「＋ 購入先」で追加した購入先を、呼び出し元が選ぶ。 */
const storeId = defineModel<StoreId | null>("storeId", { default: null });
const purchaseDate = ref<CalendarDate>(nextDay(props.today));
const nameOpen = ref(false);
const name = ref("");

// 開くたびに初期の状態に戻す。
watch(
  open,
  (value) => {
    if (!value) return;
    storeId.value = props.stores[0]?.id ?? null;
    purchaseDate.value = nextDay(props.today);
    nameOpen.value = false;
    name.value = "";
  },
  { immediate: true },
);

// 追加した直後の購入先は、購読の一覧に初めて届くまでだけ、一覧になくても選んだままにする。
const awaitedId = ref<StoreId | null>(null);
watch(storeId, (id) => {
  awaitedId.value =
    id !== null && !props.stores.some((s) => s.id === id) ? id : null;
});

watch(
  () => props.stores,
  (stores) => {
    const selected = storeId.value;
    if (selected !== null && stores.some((s) => s.id === selected)) {
      awaitedId.value = null;
      return;
    }
    if (selected !== null && selected === awaitedId.value) return;
    storeId.value = stores[0]?.id ?? null;
  },
);

const dateName = computed(() => formatCalendarDate(purchaseDate.value));
const resolved = computed(() =>
  resolveListName(name.value, purchaseDate.value),
);
const nameError = computed(() =>
  !resolved.value.ok && resolved.value.error.code === "name-too-long"
    ? `名前は${String(resolved.value.error.max)}文字以内`
    : undefined,
);
const unavailableReason = computed(() => {
  if (storeId.value === null) return "購入先がありません";
  if (!isSelectablePurchaseDate(purchaseDate.value, props.today))
    return "過去の日は選べません";
  return nameError.value;
});

function submit() {
  if (unavailableReason.value !== undefined || storeId.value === null) return;
  emit("create", {
    storeId: storeId.value,
    name: name.value,
    purchaseDate: purchaseDate.value,
  });
}
</script>

<template>
  <BottomSheet v-model:open="open" title="リストを作成">
    <form v-if="open" class="create-list" @submit.prevent="submit">
      <section class="field">
        <h3 class="field-label">どのお店？</h3>
        <StoreChoice
          v-model="storeId"
          label="どのお店？"
          :stores="props.stores"
        >
          <button type="button" class="add-store" @click="emit('addStore')">
            ＋ 購入先
          </button>
        </StoreChoice>
      </section>
      <section class="field">
        <h3 class="field-label">いつ買う？</h3>
        <DateChooser v-model="purchaseDate" :today="props.today" />
      </section>
      <AppTextField
        v-if="nameOpen"
        v-model="name"
        label="名前"
        :placeholder="dateName"
        :error="nameError"
        autocomplete="off"
      />
      <div v-else class="name-row">
        <span class="name-key">名前</span>
        <span class="name-value">{{ dateName }}</span>
        <AppButton variant="ghost" @click="nameOpen = true">変更</AppButton>
      </div>
      <AppButton
        variant="primary"
        type="submit"
        block
        :unavailable-reason="unavailableReason"
      >
        リストを作成
      </AppButton>
    </form>
  </BottomSheet>
</template>

<style scoped>
.create-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.field-label {
  margin: 0;
  font: var(--text-label);
  color: var(--color-text);
}

.add-store {
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 1.5px dashed var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-label);
  cursor: pointer;
}

.add-store:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.name-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
}

.name-key {
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.name-value {
  flex: 1 1 auto;
  min-width: 0;
  font: var(--text-list-name);
  overflow-wrap: anywhere;
}
</style>
