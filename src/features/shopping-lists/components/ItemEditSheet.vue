<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import { computed, ref, shallowRef, watch } from "vue";
import { assigneeName } from "./assignee-name";
import { labelAssignee, type Member } from "../domain/assignee";
import {
  checkItemEdit,
  type ItemChanges,
  type ItemIdentity,
  type ListItem,
} from "../domain/item";
import { parseQuantity } from "../domain/quantity";
import type { UserUid } from "@/features/groups/domain/user-uid";
import {
  duplicateNameMessage,
  nameTooLongMessage,
} from "@/shared/components/name-error";
import AppButton from "@/shared/components/AppButton.vue";
import AppTextField from "@/shared/components/AppTextField.vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import { showToast } from "@/shared/components/toast";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  item: ListItem;
  items: readonly ListItem[];
  members: readonly Member[];
  viewerUid: UserUid;
  /** 終了済みのリスト。値を見せるだけにし、定番への登録だけを出す（ui.md S-14）。 */
  readonly?: boolean;
  /** 保存・削除を押せない理由（オフラインなど、ui.md 6.2）。 */
  unavailableReason?: string | undefined;
  /** 定番に登録を押せない理由（オフライン・処理中など）。 */
  registerUnavailableReason?: string | undefined;
}>();

// 保存は開いた時の商品、削除は確かめた時の商品を渡す。その後に削除・追加し直された商品は変えない。
const emit = defineEmits<{
  save: [changes: ItemChanges, opened: ItemIdentity];
  delete: [confirmed: ItemIdentity];
  /** 商品の今の名前で定番に登録する（FR-036）。 */
  register: [];
}>();

const name = ref("");
const quantity = ref(1);
const assigneeUid = ref<UserUid>(props.viewerUid);
const confirming = ref(false);
const confirmed = shallowRef<ItemIdentity>(props.item);
// 開いた時の値。保存では、ここから変えた項目だけを渡し、開いている間の相手の変更を上書きしない。
const opened = shallowRef<ListItem>(props.item);

// 開くたびに商品の今の値に戻す。
watch(
  open,
  (value) => {
    if (!value) return;
    opened.value = props.item;
    name.value = props.item.name;
    quantity.value = props.item.quantity;
    assigneeUid.value = props.item.assigneeUid;
    confirming.value = false;
  },
  { immediate: true },
);

// 自分を先頭にする（ui.md S-14）。
const choices = computed(() =>
  [...props.members].sort(
    (a, b) =>
      Number(b.uid === props.viewerUid) - Number(a.uid === props.viewerUid),
  ),
);

const changes = computed((): ItemChanges => ({
  ...(name.value === opened.value.name ? {} : { name: name.value }),
  ...(quantity.value === opened.value.quantity
    ? {}
    : { quantity: quantity.value }),
  ...(assigneeUid.value === opened.value.assigneeUid
    ? {}
    : { assigneeUid: assigneeUid.value }),
}));

const checked = computed(() =>
  checkItemEdit(
    props.items,
    props.item,
    changes.value,
    props.members.map((m) => m.uid),
  ),
);

const canDecrease = computed(() => parseQuantity(quantity.value - 1).ok);
const canIncrease = computed(() => parseQuantity(quantity.value + 1).ok);

const nameError = computed(() => {
  if (checked.value.ok) return undefined;
  const { error } = checked.value;
  if (error.code === "name-too-long") return nameTooLongMessage(error);
  if (error.code === "item-duplicate") return duplicateNameMessage(error.name);
  return undefined;
});

const saveUnavailableReason = computed(() => {
  if (props.unavailableReason !== undefined) return props.unavailableReason;
  if (checked.value.ok) return undefined;
  switch (checked.value.error.code) {
    case "name-empty":
      return "商品名を入力";
    case "assignee-not-member":
      return "担当を選んでください";
    default:
      return nameError.value ?? "保存できません";
  }
});

const summary = computed(() => {
  const assignee = assigneeName(
    labelAssignee(props.item.assigneeUid, props.viewerUid, props.members),
  );
  return `数量 ${String(props.item.quantity)} · 担当 ${assignee} · ${
    props.item.purchased ? "購入済み" : "未購入"
  }`;
});

function save() {
  // 入力欄の Enter は保存のボタンを通らないので、ここでも止める。
  if (props.unavailableReason !== undefined) {
    showToast(props.unavailableReason);
    return;
  }
  if (checked.value.ok) emit("save", changes.value, opened.value);
}

function confirmDelete() {
  confirmed.value = props.item;
  confirming.value = true;
}
</script>

<template>
  <BottomSheet
    v-model:open="open"
    :title="props.readonly ? props.item.name : '商品を編集'"
  >
    <div v-if="open && props.readonly" class="edit">
      <p class="summary">{{ summary }}</p>
      <AppButton
        variant="primary"
        block
        :unavailable-reason="props.registerUnavailableReason"
        @click="emit('register')"
      >
        定番に登録
      </AppButton>
    </div>
    <form v-else-if="open" class="edit" @submit.prevent="save">
      <AppTextField
        v-model="name"
        label="商品名"
        :error="nameError"
        autocomplete="off"
      />
      <div class="field" role="group" aria-label="数量">
        <span class="label" aria-hidden="true">数量</span>
        <div class="stepper">
          <button
            type="button"
            class="step"
            aria-label="数量を減らす"
            :disabled="!canDecrease"
            @click="quantity--"
          >
            <Minus :size="22" aria-hidden="true" />
          </button>
          <span class="count" aria-live="polite">{{ quantity }}</span>
          <button
            type="button"
            class="step"
            aria-label="数量を増やす"
            :disabled="!canIncrease"
            @click="quantity++"
          >
            <Plus :size="22" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="field" role="group" aria-label="担当">
        <span class="label" aria-hidden="true">担当</span>
        <div class="chips">
          <button
            v-for="member in choices"
            :key="member.uid"
            type="button"
            class="chip"
            :aria-pressed="assigneeUid === member.uid ? 'true' : 'false'"
            @click="assigneeUid = member.uid"
          >
            {{ member.uid === props.viewerUid ? "自分" : member.nickname }}
          </button>
        </div>
      </div>
      <div v-if="!confirming" class="actions">
        <AppButton
          variant="primary"
          type="submit"
          block
          :unavailable-reason="saveUnavailableReason"
        >
          保存
        </AppButton>
        <AppButton
          variant="secondary"
          block
          :unavailable-reason="props.registerUnavailableReason"
          @click="emit('register')"
        >
          定番に登録
        </AppButton>
        <AppButton
          variant="ghost"
          block
          class="danger"
          :unavailable-reason="props.unavailableReason"
          @click="confirmDelete"
        >
          商品を削除
        </AppButton>
      </div>
      <div v-else class="confirm" role="group" aria-label="削除の確認">
        <p class="confirm-text">
          「{{ props.item.name }}」をリストから削除します。元に戻せません。
        </p>
        <div class="confirm-buttons">
          <AppButton variant="secondary" @click="confirming = false">
            やめる
          </AppButton>
          <AppButton
            variant="danger"
            :unavailable-reason="props.unavailableReason"
            @click="emit('delete', confirmed)"
          >
            削除する
          </AppButton>
        </div>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.edit {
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

.summary {
  margin: 0;
  font: var(--text-body);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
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

.count {
  min-width: 2ch;
  font: var(--text-number);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.chip {
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-label);
  overflow-wrap: anywhere;
  cursor: pointer;
}

.chip[aria-pressed="true"] {
  border-color: var(--color-action);
  background: var(--color-action);
  color: var(--color-on-action);
}

.actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.danger {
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

.step:focus-visible,
.chip:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
