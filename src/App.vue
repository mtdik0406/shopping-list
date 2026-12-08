<script setup lang="ts">
import "@fontsource/zen-maru-gothic/700.css";
import { useRoute, useRouter } from "vue-router";
import AppToast from "./shared/components/AppToast.vue";
import ErrorNotice from "./shared/components/ErrorNotice.vue";
import { clearError } from "./shared/components/error-notice";
import AppTabBar from "./app/components/AppTabBar.vue";

const route = useRoute();
// 失敗の通知は、出した画面を離れたら消す。
useRouter().afterEach((to, from, failure) => {
  if (!failure && to.path !== from.path) clearError();
});
</script>

<template>
  <div class="app-shell">
    <!-- 画面の失敗は、どの画面でも同じ場所（画面の上）に出す。モーダルの中の失敗は、そのモーダルに出す。 -->
    <div class="app-error"><ErrorNotice :layer="0" /></div>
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
  grid-template-rows: auto 1fr auto;
  min-height: 100dvh;
}

.app-error {
  padding: var(--space-4) var(--space-4) 0;
}

/* 空でもグリッドの1行目に残す。外すと、フッターが 1fr の行に入って画面の途中に出る。 */
.app-error:empty {
  padding: 0;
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
