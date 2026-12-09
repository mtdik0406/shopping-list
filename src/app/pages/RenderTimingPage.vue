<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import RenderTimingScreen from "../components/RenderTimingScreen.vue";
import { summarizeTimings } from "../composables/render-timing-summary";
import { useRenderTiming } from "../providers/render-timing";

// 開発用のビルドだけの画面（validation.md PoC-03）。
const router = useRouter();
const { current, setNetwork, clear } = useRenderTiming();
const confirmingClear = ref(false);
const summaries = computed(() => summarizeTimings(current.value.samples));
</script>

<template>
  <RenderTimingScreen
    :network="current.network"
    :summaries="summaries"
    @back="router.push({ name: 'settings' })"
    @network="setNetwork"
    @clear="confirmingClear = true"
  />
  <ConfirmDialog
    v-model:open="confirmingClear"
    title="記録を消しますか"
    confirm-label="消す"
    danger
    @confirm="clear"
  />
</template>
