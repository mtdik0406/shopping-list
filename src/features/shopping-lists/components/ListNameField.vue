<script setup lang="ts">
import { ref } from "vue";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";

const name = defineModel<string>({ required: true });

const props = defineProps<{
  /** 名前が空のときに使う、購入予定日の名前。 */
  dateName: string;
  error?: string | undefined;
}>();

const editing = ref(false);
</script>

<!-- ui.md S-11・S-18 の名前の行。「変更」で入力欄を開く。 -->
<template>
  <AppTextField
    v-if="editing"
    v-model="name"
    label="名前"
    :placeholder="props.dateName"
    :error="props.error"
    autocomplete="off"
  />
  <div v-else class="name-row">
    <span class="name-key">名前</span>
    <span class="name-value">{{ props.dateName }}</span>
    <AppButton variant="ghost" @click="editing = true">変更</AppButton>
  </div>
</template>

<style scoped>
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
