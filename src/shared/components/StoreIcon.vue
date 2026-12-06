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
  /** 購入先のアイコン（12種）。未設定・不明はお店のアイコン（ui.md S-22）。 */
  iconKey: string | null;
  size?: number;
}>();

const ICONS = {
  cart: ShoppingCart,
  pill: Pill,
  bread: Croissant,
  fish: Fish,
  veg: Carrot,
  home: House,
  tool: Wrench,
  shirt: Shirt,
  cafe: Coffee,
  gift: Gift,
  store: Store,
  book: Book,
} as const;

const icon = computed(() =>
  props.iconKey !== null && props.iconKey in ICONS
    ? ICONS[props.iconKey as keyof typeof ICONS]
    : Store,
);
</script>

<template>
  <component :is="icon" :size="props.size ?? 24" aria-hidden="true" />
</template>
