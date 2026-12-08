<script setup lang="ts">
import ErrorBanner from "./ErrorBanner.vue";
import { currentError } from "./error-notice";

// 画面・シートの見出しの下に置く（ui.md S-02 と同じ）。
const props = defineProps<{
  /** 0 は画面。モーダルの中に置くときは、そのモーダルの層の番号。 */
  layer: number;
}>();
</script>

<template>
  <ErrorBanner
    v-if="currentError && currentError.layer === props.layer"
    :key="currentError.id"
    :title="currentError.title"
    :description="currentError.description"
    class="error-notice"
  />
</template>

<style scoped>
.error-notice {
  margin: var(--space-2) 0 var(--space-4);
}
</style>
