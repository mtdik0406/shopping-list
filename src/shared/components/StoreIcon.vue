<script setup lang="ts">
import {
  Book,
  Carrot,
  Coffee,
  Croissant,
  Fish,
  Gift,
  House,
  Pill,
  Shirt,
  ShoppingCart,
  Store,
  Wrench,
} from "@lucide/vue";
import { computed } from "vue";

const props = defineProps<{
  iconKey: string | null;
  /** 名前と並べるチップの中では、枠を付けず、読み上げもしない。 */
  plain?: boolean;
}>();

// iconKey の12種（architecture.md 第4章 stores）。読み上げの名前はプロトタイプに合わせる。
const ICONS = {
  cart: { icon: ShoppingCart, label: "カート" },
  pill: { icon: Pill, label: "薬" },
  bread: { icon: Croissant, label: "パン" },
  fish: { icon: Fish, label: "魚" },
  veg: { icon: Carrot, label: "野菜" },
  home: { icon: House, label: "日用品" },
  tool: { icon: Wrench, label: "工具" },
  shirt: { icon: Shirt, label: "衣類" },
  cafe: { icon: Coffee, label: "カフェ" },
  gift: { icon: Gift, label: "ギフト" },
  store: { icon: Store, label: "お店" },
  book: { icon: Book, label: "本" },
};

const shown = computed(() =>
  props.iconKey !== null && props.iconKey in ICONS
    ? ICONS[props.iconKey as keyof typeof ICONS]
    : ICONS.store,
);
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
