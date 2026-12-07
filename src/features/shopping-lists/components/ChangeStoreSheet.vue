<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { checkStoreChange, initialStoreChoice } from "../domain/list";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import StoreChoice from "@/shared/components/StoreChoice.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  currentStoreId: StoreId;
}>();

const emit = defineEmits<{ change: [storeId: StoreId] }>();

const storeId = ref<StoreId | null>(null);

watch(
  open,
  (value) => {
    if (value)
      storeId.value = initialStoreChoice(props.currentStoreId, props.stores);
  },
  { immediate: true },
);

watch(
  () => props.stores,
  (stores) => {
    if (!stores.some((s) => s.id === storeId.value))
      storeId.value = initialStoreChoice(props.currentStoreId, props.stores);
  },
);

const checked = computed(() =>
  checkStoreChange(props.currentStoreId, storeId.value),
);
const unavailableReason = computed(() => {
  if (checked.value.ok) return undefined;
  return checked.value.error.code === "store-unselected"
    ? "購入先を選んでください"
    : "今と同じ購入先です";
});

function submit() {
  if (checked.value.ok) emit("change", checked.value.value);
}
</script>

<template>
  <BottomSheet v-model:open="open" title="購入先を変更">
    <form v-if="open" class="change-store" @submit.prevent="submit">
      <StoreChoice v-model="storeId" label="購入先" :stores="props.stores" />
      <AppButton
        variant="primary"
        type="submit"
        block
        :unavailable-reason="unavailableReason"
      >
        変更する
      </AppButton>
    </form>
  </BottomSheet>
</template>

<style scoped>
.change-store {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
</style>
