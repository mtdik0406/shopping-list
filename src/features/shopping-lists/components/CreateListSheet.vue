<script setup lang="ts">
import { computed, ref, watch } from "vue";
import DateChooser from "./DateChooser.vue";
import StoreChoice from "./StoreChoice.vue";
import { isSelectablePurchaseDate, resolveListName } from "../domain/list";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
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
}>();

const storeId = ref<StoreId | null>(null);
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

watch(
  () => props.stores,
  (stores) => {
    if (!stores.some((s) => s.id === storeId.value))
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
        />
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
