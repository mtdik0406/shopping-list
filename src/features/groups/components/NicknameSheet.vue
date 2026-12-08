<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { parseNickname } from "../domain/nickname";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import { nameTooLongMessage } from "@/shared/components/name-error";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{ current: string }>();
const emit = defineEmits<{ save: [nickname: string] }>();

const nickname = ref(props.current);
watch(open, (value) => {
  if (value) nickname.value = props.current;
});

const parsed = computed(() => parseNickname(nickname.value));
const lengthError = computed(() =>
  !parsed.value.ok && parsed.value.error.code === "name-too-long"
    ? nameTooLongMessage(parsed.value.error)
    : undefined,
);
const unavailableReason = computed(() =>
  parsed.value.ok ? undefined : (lengthError.value ?? "呼び名を入れてください"),
);

function submit() {
  if (parsed.value.ok) emit("save", nickname.value);
}
</script>

<template>
  <BottomSheet v-model:open="open" title="呼び名">
    <form v-if="open" class="nickname-form" @submit.prevent="submit">
      <AppTextField
        v-model="nickname"
        label="呼び名"
        autocomplete="nickname"
        :error="lengthError"
      />
      <AppButton
        variant="primary"
        type="submit"
        block
        :unavailable-reason="unavailableReason"
      >
        保存
      </AppButton>
    </form>
  </BottomSheet>
</template>

<style scoped>
.nickname-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding-top: var(--space-2);
}
</style>
