<script setup lang="ts">
import { ref, watch } from "vue";
import StoreChoice from "./StoreChoice.vue";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  currentStoreId: StoreId;
}>();

const emit = defineEmits<{ change: [storeId: StoreId] }>();

const storeId = ref<StoreId | null>(props.currentStoreId);

watch(open, (value) => {
  if (value) storeId.value = props.currentStoreId;
});

function submit() {
  if (storeId.value !== null) emit("change", storeId.value);
}
</script>

<template>
  <BottomSheet v-model:open="open" title="購入先を変更">
    <form v-if="open" class="change-store" @submit.prevent="submit">
      <StoreChoice v-model="storeId" label="購入先" :stores="props.stores" />
      <AppButton variant="primary" type="submit" block>変更する</AppButton>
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
