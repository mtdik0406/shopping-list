import { createPinia } from "pinia";
import { registerSW } from "virtual:pwa-register";
import { createApp } from "vue";
import App from "./App.vue";
import { registerServiceWorker } from "./app/providers/service-worker";
import { router } from "./app/router";
import "./shared/styles/tokens.css";
import "./shared/styles/base.css";

createApp(App).use(createPinia()).use(router).mount("#app");
registerServiceWorker(registerSW);
