<script setup lang="ts">
import ErrorBanner from "./ErrorBanner.vue";
import { currentError } from "./error-notice";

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
    :focus="currentError.focus"
  />
</template>
