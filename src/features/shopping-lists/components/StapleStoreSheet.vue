<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { StoreId, StoreOption } from "@/features/stores/domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import StoreChoice from "@/shared/components/StoreChoice.vue";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  itemName: string;
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{ register: [storeId: StoreId] }>();

const storeId = ref<StoreId | null>(null);

watch(open, (value) => {
  if (value) storeId.value = null;
});

const reason = computed(() => {
  if (props.unavailableReason !== undefined) return props.unavailableReason;
  return props.stores.some((s) => s.id === storeId.value)
    ? undefined
    : "お店を選んでください";
});

function submit() {
  if (reason.value === undefined && storeId.value !== null)
    emit("register", storeId.value);
}
</script>

<!-- リストの購入先が見つからない異常データのときだけ、定番の登録先を選ばせる（FR-036、ui.md S-14）。 -->
<template>
  <BottomSheet v-model:open="open" title="定番に登録するお店">
    <form v-if="open" class="staple-store" @submit.prevent="submit">
      <p class="message">
        このリストのお店が見つかりません。「{{
          props.itemName
        }}」を登録するお店を選んでください。
      </p>
      <StoreChoice v-model="storeId" label="お店" :stores="props.stores" />
      <p v-if="props.stores.length === 0" class="message">購入先なし</p>
      <AppButton
        variant="primary"
        type="submit"
        block
        :unavailable-reason="reason"
      >
        定番に登録
      </AppButton>
    </form>
  </BottomSheet>
</template>

<style scoped>
.staple-store {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.message {
  margin: 0;
  font: var(--text-body);
  overflow-wrap: anywhere;
}
</style>
