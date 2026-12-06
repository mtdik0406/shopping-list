import {
  createRouter,
  createWebHistory,
  type Router,
  type RouteRecordRaw,
} from "vue-router";
import { type Access, redirectFor, type SessionState } from "./access";
import LoginPage from "../pages/LoginPage.vue";
import PlaceholderPage from "../pages/PlaceholderPage.vue";
import RemovedPage from "../pages/RemovedPage.vue";
import UnavailablePage from "../pages/UnavailablePage.vue";
import WelcomePage from "../pages/WelcomePage.vue";
import { useSessionStore } from "../providers/session";

declare module "vue-router" {
  interface RouteMeta {
    access: Access;
  }
}

export const routes: RouteRecordRaw[] = [
  { path: "/", redirect: { name: "lists" } },
  {
    path: "/login",
    name: "login",
    component: LoginPage,
    meta: { access: "signed-out" },
  },
  {
    path: "/welcome",
    name: "welcome",
    component: WelcomePage,
    meta: { access: "no-group" },
  },
  {
    path: "/lists",
    name: "lists",
    component: PlaceholderPage,
    meta: { access: "member" },
  },
  {
    path: "/removed",
    name: "removed",
    component: RemovedPage,
    meta: { access: "removed" },
  },
  {
    path: "/unavailable",
    name: "unavailable",
    component: UnavailablePage,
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
    return home === undefined ? true : { name: home, replace: true };
  });
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});
installSessionGuard(router);
