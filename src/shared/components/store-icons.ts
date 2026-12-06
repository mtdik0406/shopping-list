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

// iconKey の12種（architecture.md 第4章 stores）。並びは ui.md S-22、読み上げの名前はプロトタイプに合わせる。
export const STORE_ICONS = {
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

/** iconKey が未設定（null）のときに表示するアイコン（FR-011）。 */
export const DEFAULT_STORE_ICON = "store";

export function storeIconOf(iconKey: string | null) {
  return iconKey !== null && Object.hasOwn(STORE_ICONS, iconKey)
    ? STORE_ICONS[iconKey as keyof typeof STORE_ICONS]
    : STORE_ICONS[DEFAULT_STORE_ICON];
}
