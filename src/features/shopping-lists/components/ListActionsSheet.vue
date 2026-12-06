<script setup lang="ts">
import BottomSheet from "@/shared/components/BottomSheet.vue";

const open = defineModel<boolean>("open", { required: true });

const emit = defineEmits<{ changeStore: [] }>();
</script>

<!-- S-15 その他（「…」）。項目は担当の Issue で加える（ui.md S-15）。 -->
<template>
  <BottomSheet v-model:open="open" title="その他">
    <ul class="actions">
      <li>
        <button type="button" class="action" @click="emit('changeStore')">
          購入先を変更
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

.action:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
