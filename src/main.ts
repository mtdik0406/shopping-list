import { createPinia } from "pinia";
import { registerSW } from "virtual:pwa-register";
import { createApp } from "vue";
import App from "./App.vue";
import { registerServiceWorker } from "./app/providers/service-worker";
import {
  followForgettingElsewhere,
  prefetchWhileMember,
  useSessionStore,
} from "./app/providers/session";
import { router } from "./app/router";
import "./shared/styles/tokens.css";
import "./shared/styles/base.css";

const pinia = createPinia();
createApp(App).use(pinia).use(router).mount("#app");
prefetchWhileMember(useSessionStore(pinia));
followForgettingElsewhere();
registerServiceWorker(registerSW);
