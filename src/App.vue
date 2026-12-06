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
      <div id="app-footer-action" class="app-footer-action" />
      <AppToast :layer="0" />
      <!-- 画面の下に固定する入力欄（買い物画面の QuickAddBar）。トーストはその直上に出る。 -->
      <div id="app-footer-bar" />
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

/* 画面の右下に置く操作（「＋ リスト」など）。下部タブの上に出す。 */
.app-footer-action {
  position: absolute;
  right: var(--space-4);
  bottom: 100%;
  padding-bottom: var(--space-4);
}

.app-footer-bare {
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
