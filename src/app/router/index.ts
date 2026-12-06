import { createRouter, createWebHistory } from "vue-router";
import PlaceholderPage from "../pages/PlaceholderPage.vue";

declare module "vue-router" {
  interface RouteMeta {
    /** 下部タブを出す画面（ui.md 3.1）。 */
    tabBar?: boolean;
  }
}

export const routes = [
  { path: "/", name: "placeholder", component: PlaceholderPage },
  {
    path: "/lists",
    name: "lists",
    component: PlaceholderPage,
    props: { title: "買い物リスト" },
    meta: { tabBar: true },
  },
  {
    path: "/staples",
    name: "staples",
    component: PlaceholderPage,
    props: { title: "定番" },
    meta: { tabBar: true },
  },
  {
    path: "/settings",
    name: "settings",
    component: PlaceholderPage,
    props: { title: "設定" },
    meta: { tabBar: true },
  },
];

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});
