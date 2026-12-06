<script setup lang="ts">
import "@fontsource/zen-maru-gothic/700.css";
import { useRoute } from "vue-router";
import AppToast from "./shared/components/AppToast.vue";
import AppTabBar from "./app/components/AppTabBar.vue";

const route = useRoute();
</script>

<template>
  <div class="app-shell">
    <RouterView />
    <div class="app-footer" :class="{ 'app-footer-bare': !route.meta.tabBar }">
      <AppToast :layer="0" />
      <AppTabBar v-if="route.meta.tabBar" />
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  display: grid;
  grid-template-rows: 1fr auto;
  min-height: 100dvh;
}

.app-footer {
  position: sticky;
  bottom: 0;
}

.app-footer-bare {
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
