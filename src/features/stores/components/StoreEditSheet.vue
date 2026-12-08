<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  checkStoreName,
  type StoreId,
  type StoreOption,
} from "../domain/store";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import {
  DEFAULT_STORE_ICON,
  STORE_ICONS,
} from "@/shared/components/store-icons";
import { showToast } from "@/shared/components/toast";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  stores: readonly StoreOption[];
  /** 追加なら null。 */
  editing: StoreOption | null;
  /** 編集中の購入先がリスト・定番から参照されているか。 */
  inUse?: boolean;
  /** 保存・削除の処理中。 */
  busy?: boolean;
  /** 保存・削除を押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{
  save: [store: { name: string; iconKey: string | null }];
  delete: [storeId: StoreId];
}>();

const BUSY = "処理中です";

const name = ref("");
const iconKey = ref<string | null>(null);
const confirming = ref(false);

watch(
  open,
  (value) => {
    if (!value) return;
    name.value = props.editing?.name ?? "";
    iconKey.value = props.editing?.iconKey ?? null;
    confirming.value = false;
  },
  { immediate: true },
);

const checked = computed(() =>
  checkStoreName(props.stores, props.editing?.id ?? null, name.value),
);
const nameError = computed(() => {
  if (checked.value.ok) return undefined;
  const { error } = checked.value;
  switch (error.code) {
    case "name-too-long":
      return `名前は${String(error.max)}文字以内`;
    case "store-duplicate":
      return "同じ名前の購入先があります";
    case "name-empty":
      return undefined;
  }
});
const writeUnavailableReason = computed(() =>
  props.busy ? BUSY : props.unavailableReason,
);
const saveUnavailableReason = computed(() => {
  if (writeUnavailableReason.value !== undefined)
    return writeUnavailableReason.value;
  return checked.value.ok
    ? undefined
    : (nameError.value ?? "名前を入れてください");
});
const deleteUnavailableReason = computed(
  () =>
    writeUnavailableReason.value ??
    (props.inUse ? "使用中のため削除できません" : undefined),
);

const icons = Object.entries(STORE_ICONS);

function submit() {
  if (saveUnavailableReason.value !== undefined || !checked.value.ok) return;
  emit("save", { name: name.value, iconKey: iconKey.value });
}

// 確認を開いた後に参照が作られても、拒否は Repository に任せる（AC-06）。
function confirmDelete() {
  if (!props.editing) return;
  if (writeUnavailableReason.value !== undefined) {
    showToast(writeUnavailableReason.value);
    return;
  }
  emit("delete", props.editing.id);
}
</script>

<template>
  <BottomSheet
    v-model:open="open"
    :title="props.editing ? '購入先を編集' : '購入先を追加'"
  >
    <form v-if="open" class="store-edit" @submit.prevent="submit">
      <AppTextField
        v-model="name"
        label="名前"
        placeholder="例：ホームセンター"
        :error="nameError"
        autocomplete="off"
      />
      <section class="field">
        <h3 class="field-label">アイコン</h3>
        <div class="icon-grid" role="group" aria-label="アイコン">
          <button
            v-for="[key, icon] in icons"
            :key="key"
            type="button"
            class="icon-choice"
            :aria-label="icon.label"
            :aria-pressed="
              (iconKey ?? DEFAULT_STORE_ICON) === key ? 'true' : 'false'
            "
            @click="iconKey = key"
          >
            <component :is="icon.icon" :size="24" aria-hidden="true" />
          </button>
        </div>
      </section>
      <div class="actions">
        <AppButton
          variant="primary"
          type="submit"
          block
          :unavailable-reason="saveUnavailableReason"
        >
          {{ props.editing ? "保存" : "追加" }}
        </AppButton>
        <AppButton
          v-if="props.editing"
          variant="ghost"
          block
          class="delete"
          :unavailable-reason="deleteUnavailableReason"
          @click="confirming = true"
        >
          購入先を削除
        </AppButton>
      </div>
    </form>
    <ConfirmDialog
      v-if="props.editing"
      v-model:open="confirming"
      :title="`『${props.editing.name}』を削除しますか`"
      confirm-label="削除する"
      danger
      @confirm="confirmDelete"
    />
  </BottomSheet>
</template>

<style scoped>
.store-edit {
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

.icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--tap-min), 1fr));
  gap: var(--space-2);
}

.icon-choice {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-min);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
}

.icon-choice[aria-pressed="true"] {
  border-color: var(--color-action);
  background: var(--color-action);
  color: var(--color-on-action);
}

.icon-choice:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.delete:not([aria-disabled="true"]) {
  color: var(--color-danger);
}
</style>
