<script setup lang="ts">
import { computed } from "vue";
import BottomSheet from "@/shared/components/BottomSheet.vue";
import { showToast } from "@/shared/components/toast";

const open = defineModel<boolean>("open", { required: true });

const props = defineProps<{
  status: "active" | "closed";
  /** オンラインが要る操作を押せない理由（ui.md 第4章「オフライン」）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{ changeStore: []; finish: []; delete: [] }>();

type Action = "changeStore" | "finish" | "delete";

const actions = computed(() =>
  props.status === "active"
    ? [
        { key: "changeStore" as const, label: "購入先を変更", danger: false },
        { key: "finish" as const, label: "買い物を終える", danger: false },
        { key: "delete" as const, label: "リストを削除", danger: true },
      ]
    : [{ key: "delete" as const, label: "履歴を削除", danger: true }],
);

// AppButton と同じく、押せないときも押下を受けて理由を出す（ui.md 第7章）。
function run(key: Action) {
  if (props.unavailableReason !== undefined) {
    showToast(props.unavailableReason);
    return;
  }
  switch (key) {
    case "changeStore":
      emit("changeStore");
      return;
    case "finish":
      emit("finish");
      return;
    case "delete":
      emit("delete");
      return;
  }
}
</script>

<!-- S-15 その他（「…」）。「未購入を新しいリストへ」は S-18（#105）で加える。 -->
<template>
  <BottomSheet v-model:open="open" title="その他">
    <ul class="actions">
      <li v-for="action in actions" :key="action.key">
        <button
          type="button"
          class="action"
          :class="{
            'action-danger': action.danger,
            'action-unavailable': props.unavailableReason !== undefined,
          }"
          :aria-disabled="
            props.unavailableReason !== undefined ? 'true' : undefined
          "
          @click="run(action.key)"
        >
          {{ action.label }}
        </button>
      </li>
    </ul>
  </BottomSheet>
</template>

<style scoped>
.actions {
  margin: 0;
  padding: 0;
  list-style: none;
}

.action {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: var(--tap-min);
  padding: var(--space-2) 0;
  border: 0;
  border-bottom: 1px solid var(--color-separator);
  background: transparent;
  color: var(--color-text);
  font: var(--text-body);
  text-align: left;
  cursor: pointer;
}

.action-danger {
  color: var(--color-danger);
}

.action-unavailable {
  color: var(--color-on-disabled);
  cursor: not-allowed;
}

.action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
