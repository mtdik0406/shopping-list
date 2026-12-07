import {
  createRouter,
  createWebHistory,
  type Router,
  type RouteRecordRaw,
} from "vue-router";
import { type Access, redirectFor, type SessionState } from "./access";
import { rememberJoin, takeRememberedJoin } from "./join-return";
import { useSessionStore } from "../providers/session";

declare module "vue-router" {
  interface RouteMeta {
    access: Access;
    /** 下部タブを出す画面（ui.md 3.1）。 */
    tabBar?: boolean;
  }
}

export const routes: RouteRecordRaw[] = [
  { path: "/", redirect: { name: "lists" } },
  {
    path: "/login",
    name: "login",
    component: () => import("../pages/LoginPage.vue"),
    meta: { access: "signed-out" },
  },
  {
    path: "/welcome",
    name: "welcome",
    component: () => import("../pages/WelcomePage.vue"),
    meta: { access: "no-group" },
  },
  {
    path: "/lists",
    name: "lists",
    component: () => import("../pages/ListsPage.vue"),
    meta: { access: "member", tabBar: true },
  },
  {
    path: "/lists/:listId",
    name: "list",
    component: () => import("../pages/ShoppingListPage.vue"),
    meta: { access: "member" },
  },
  {
    path: "/lists/:listId/carry-over",
    name: "carry-over",
    component: () => import("../pages/CarryOverPage.vue"),
    meta: { access: "member" },
  },
  {
    path: "/staples",
    name: "staples",
    component: () => import("../pages/PlaceholderPage.vue"),
    props: { title: "定番" },
    meta: { access: "member", tabBar: true },
  },
  {
    path: "/settings",
    name: "settings",
    component: () => import("../pages/SettingsPage.vue"),
    meta: { access: "member", tabBar: true },
  },
  {
    path: "/settings/members",
    name: "members",
    component: () => import("../pages/MembersPage.vue"),
    meta: { access: "member" },
  },
  {
    path: "/settings/stores",
    name: "stores",
    component: () => import("../pages/StoresPage.vue"),
    meta: { access: "member" },
  },
  {
    path: "/join/:groupId/:invitationId",
    name: "join",
    component: () => import("../pages/JoinPage.vue"),
    meta: { access: "invited" },
  },
  {
    path: "/removed",
    name: "removed",
    component: () => import("../pages/RemovedPage.vue"),
    meta: { access: "removed" },
  },
  {
    path: "/unavailable",
    name: "unavailable",
    component: () => import("../pages/UnavailablePage.vue"),
    meta: { access: "failed" },
  },
  { path: "/:pathMatch(.*)*", redirect: { name: "lists" } },
];

/** 起動時の振り分け。UX のためのもので、認可は Security Rules が担う（ui.md 3.3）。 */
function installSessionGuard(router: Router) {
  router.beforeEach(async (to) => {
    const session = useSessionStore();
    await session.ensureLoaded();
    const state: SessionState =
      session.phase === "failed"
        ? { phase: "failed" }
        : session.auth.type === "signed-in"
          ? {
              phase: "ready",
              signedIn: true,
              membership: session.membership.type,
            }
          : { phase: "ready", signedIn: false };
    const home = redirectFor(to.meta.access, state);
    if (home === "login" && to.meta.access === "invited")
      rememberJoin(to.fullPath);
    if (
      state.phase === "ready" &&
      state.signedIn &&
      to.meta.access !== "invited"
    ) {
      const join = takeRememberedJoin();
      if (join !== null) return { path: join, replace: true };
    }
    return home === undefined ? true : { name: home, replace: true };
  });
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});
installSessionGuard(router);
