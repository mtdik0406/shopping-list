<script setup lang="ts">
import "@fontsource/zen-maru-gothic/700.css";
import { computed, useTemplateRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppToast from "./shared/components/AppToast.vue";
import ErrorNotice from "./shared/components/ErrorNotice.vue";
import { clearError } from "./shared/components/error-notice";
import AppTabBar from "./app/components/AppTabBar.vue";
import { useKeyboardInset } from "./app/composables/keyboard-inset";

const route = useRoute();
// 失敗の通知は、出した画面を離れたら消す。
useRouter().afterEach((to, from, failure) => {
  if (!failure && to.path !== from.path) clearError();
});

const keyboard = useKeyboardInset(useTemplateRef("layoutViewport"));
const footerStyle = computed(() =>
  keyboard.value.visibleHeight === undefined
    ? undefined
    : {
        "--keyboard-inset": `${String(keyboard.value.inset)}px`,
        "--visible-height": `${String(keyboard.value.visibleHeight)}px`,
      },
);
</script>

<template>
  <div class="app-shell">
    <!-- 画面の失敗は、どの画面でも同じ場所（画面の上）に出す。モーダルの中の失敗は、そのモーダルに出す。 -->
    <div class="app-error"><ErrorNotice :layer="0" /></div>
    <RouterView />
    <div
      class="app-footer"
      :class="{
        'app-footer-bare': !route.meta.tabBar,
        'app-footer-lifted': footerStyle !== undefined,
      }"
      :style="footerStyle"
    >
      <div id="app-footer-action" class="app-footer-action" />
      <AppToast :layer="0" />
      <!-- 画面の下に固定する入力欄（買い物画面の QuickAddBar）。トーストはその直上に出る。 -->
      <div id="app-footer-bar" class="app-footer-bar" />
      <AppTabBar v-if="route.meta.tabBar" />
    </div>
    <div ref="layoutViewport" class="layout-viewport" aria-hidden="true" />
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

/*
 * キーボードで見えている範囲が縮んでいて、フッターの中にフォーカスがあるときだけ、フッターを見えている範囲の下端に置き、
 * 高さをその範囲に収める。収まらない分は、縮められる部品（定番の候補パネル）を縮める。
 */
.app-footer-lifted:focus-within {
  display: flex;
  flex-direction: column;
  max-height: var(--visible-height);
  bottom: var(--keyboard-inset);
  padding-bottom: 0;
}

.app-footer-lifted:focus-within .app-footer-bar {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.layout-viewport {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  width: 0;
  visibility: hidden;
  pointer-events: none;
}
</style>
