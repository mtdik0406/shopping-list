<script setup lang="ts">
import "@fontsource/zen-maru-gothic/700.css";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import AppToast from "./shared/components/AppToast.vue";
import ErrorNotice from "./shared/components/ErrorNotice.vue";
import { clearError } from "./shared/components/error-notice";
import AppTabBar from "./app/components/AppTabBar.vue";
import { useKeyboardInset } from "./app/composables/keyboard-inset";
import { useElementHeight } from "./shared/components/element-height";

const route = useRoute();
const router = useRouter();
// 失敗の通知は、出した画面を離れたら消す。
router.afterEach((to, from, failure) => {
  if (!failure && to.path !== from.path) clearError();
});

const keyboard = useKeyboardInset(useTemplateRef("layoutViewport"));

/*
 * iOS は、キーボードを出すと、入力欄を見せるために見えている範囲を画面の下へ動かすので、
 * 下部の入力欄を使う間は、画面全体を見えている範囲に重ね、画面の中身はその中でスクロールさせる。
 * 中身のスクロールの位置は、重ねる前と後で引き継ぐ。
 */
const footer = useTemplateRef("footer");
const footerHeight = useElementHeight(footer);
const toast = useTemplateRef("toast");
const toastHeight = useElementHeight(computed(() => toast.value?.box ?? null));
const shellStyle = computed(() => ({
  "--app-footer-height": `${String(footerHeight.value)}px`,
  // トーストは入力欄との間を空けて出す（AppToast）。
  "--app-toast-cover":
    toastHeight.value > 0
      ? `calc(${String(toastHeight.value)}px + var(--space-2))`
      : "0px",
  ...(keyboard.value.visibleHeight === undefined
    ? {}
    : {
        "--visible-top": `${String(keyboard.value.offsetTop)}px`,
        "--visible-height": `${String(keyboard.value.visibleHeight)}px`,
      }),
}));
const main = useTemplateRef("main");
const footerFocused = shallowRef(false);
const fitted = computed(
  () => footerFocused.value && keyboard.value.visibleHeight !== undefined,
);

// 焦点のある部品が消えても focusout は届かないことがあるので、見えている範囲が変わるたびにも確かめ直す。
function syncFooterFocus() {
  footerFocused.value = footer.value?.contains(document.activeElement) ?? false;
}
watch(keyboard, syncFooterFocus);

function onFooterFocusOut(event: FocusEvent) {
  const next = event.relatedTarget;
  footerFocused.value =
    next instanceof Node && (footer.value?.contains(next) ?? false);
}

// キーボードが出ていない間の、画面のスクロールの位置。キーボードが出るときに iOS が動かした分は含めない。
let windowScroll = 0;
function recordWindowScroll() {
  if (keyboard.value.visibleHeight === undefined) windowScroll = window.scrollY;
}
onMounted(() => {
  window.addEventListener("scroll", recordWindowScroll, { passive: true });
});
onBeforeUnmount(() => {
  window.removeEventListener("scroll", recordWindowScroll);
});

watch(fitted, async (on) => {
  const scroller = main.value;
  if (!scroller) return;
  const top = on ? windowScroll : scroller.scrollTop;
  await nextTick();
  if (on) scroller.scrollTop = top;
  else window.scrollTo(0, top);
});

// 重ねている間に画面を移ったら、次の画面は先頭から表示する。
router.afterEach((to, from, failure) => {
  if (failure || to.path === from.path) return;
  if (main.value) main.value.scrollTop = 0;
  windowScroll = 0;
  syncFooterFocus();
});
</script>

<template>
  <div
    class="app-shell"
    :class="{ 'app-shell-fitted': fitted }"
    :style="shellStyle"
  >
    <!-- 画面の失敗は、どの画面でも同じ場所（画面の上）に出す。モーダルの中の失敗は、そのモーダルに出す。 -->
    <div class="app-error"><ErrorNotice :layer="0" /></div>
    <div ref="main" class="app-main"><RouterView /></div>
    <div
      ref="footer"
      class="app-footer"
      :class="{ 'app-footer-bare': !route.meta.tabBar }"
      @focusin="syncFooterFocus"
      @focusout="onFooterFocusOut"
    >
      <div id="app-footer-action" class="app-footer-action" />
      <AppToast ref="toast" :layer="0" />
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

/*
 * 画面の中身のうち、下に固定したフッターとその上のトーストに隠れる高さ。行を見える位置まで動かすときに使う。
 * トーストを出している間は、末尾の行もトーストの上まで動かせるよう、その高さだけ中身の下を空ける。
 */
.app-main {
  --app-footer-cover: calc(var(--app-footer-height) + var(--app-toast-cover));

  padding-bottom: var(--app-toast-cover);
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

/* 下部の入力欄を使う間は、画面全体を見えている範囲に重ねる。収まらない分は、縮められる部品（定番の候補パネル）を縮める。 */
.app-shell-fitted {
  position: fixed;
  top: var(--visible-top);
  right: 0;
  left: 0;
  height: var(--visible-height);
  min-height: 0;
  overflow: hidden;

  /* フッターは、失敗の通知の行を除いた高さに収める。 */
  grid-template-rows: auto minmax(0, 1fr) minmax(0, auto);
}

.app-shell-fitted .app-main {
  --app-footer-cover: var(--app-toast-cover);

  min-height: 0;
  overflow-y: auto;
}

.app-shell-fitted .app-footer {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-bottom: 0;
}

.app-shell-fitted .app-footer-bar {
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
