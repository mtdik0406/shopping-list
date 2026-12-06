<script setup lang="ts">
import { Settings, ShoppingCart, Star } from "@lucide/vue";

const tabs = [
  { to: "/lists", label: "買い物", icon: ShoppingCart },
  { to: "/staples", label: "定番", icon: Star },
  { to: "/settings", label: "設定", icon: Settings },
] as const;
</script>

<template>
  <nav class="tab-bar" aria-label="メイン">
    <RouterLink
      v-for="tab in tabs"
      :key="tab.to"
      :to="tab.to"
      class="tab"
      active-class="tab-active"
    >
      <component :is="tab.icon" :size="24" />
      <span class="tab-label">{{ tab.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.tab-bar {
  display: flex;
  padding: var(--space-1) var(--space-2)
    max(var(--space-2), env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-separator);
  background: var(--color-surface);
}

.tab {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: var(--space-1);
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: var(--tap-min);
  padding: var(--space-1) 0;
  color: var(--color-text-secondary);
  text-decoration: none;
}

.tab:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.tab-active {
  box-shadow: inset 0 3px 0 var(--color-action);
  color: var(--color-text);
}

.tab-label {
  font: var(--text-tab);
}
</style>
