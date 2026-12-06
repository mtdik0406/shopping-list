<script setup lang="ts">
import { computed } from "vue";
import { storeIconOf } from "./store-icons";

const props = defineProps<{
  iconKey: string | null;
  /** 名前と並べるチップの中では、枠を付けず、読み上げもしない。 */
  plain?: boolean;
}>();

const shown = computed(() => storeIconOf(props.iconKey));
</script>

<template>
  <component
    :is="shown.icon"
    v-if="props.plain"
    :size="20"
    aria-hidden="true"
  />
  <span v-else class="store-icon" role="img" :aria-label="shown.label">
    <component :is="shown.icon" :size="22" aria-hidden="true" />
  </span>
</template>

<style scoped>
.store-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: var(--color-muted);
  color: var(--color-text);
}
</style>
