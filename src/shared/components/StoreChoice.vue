<script setup lang="ts" generic="Id extends string">
import StoreIcon from "./StoreIcon.vue";

const selected = defineModel<Id | null>({ required: true });

const props = defineProps<{
  label: string;
  stores: readonly {
    readonly id: Id;
    readonly name: string;
    readonly iconKey: string | null;
  }[];
}>();
</script>

<template>
  <div class="store-choice" role="group" :aria-label="props.label">
    <button
      v-for="store in props.stores"
      :key="store.id"
      type="button"
      class="chip"
      :aria-pressed="selected === store.id ? 'true' : 'false'"
      @click="selected = store.id"
    >
      <StoreIcon :icon-key="store.iconKey" plain />
      <span class="chip-label">{{ store.name }}</span>
    </button>
    <slot />
  </div>
</template>

<style scoped>
.store-choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  max-width: 100%;
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 1.5px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-surface);
  color: var(--color-text);
  font: var(--text-label);
  cursor: pointer;
}

.chip[aria-pressed="true"] {
  border-color: var(--color-action);
  background: var(--color-action);
  color: var(--color-on-action);
}

.chip:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.chip-label {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
