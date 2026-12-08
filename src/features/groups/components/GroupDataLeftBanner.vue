<script setup lang="ts">
import ErrorBanner from "@/shared/components/ErrorBanner.vue";
</script>

<!-- 所属がなくなった後に、端末に保存したグループの内容を消せなかった（FR-007）。 -->
<template>
  <ErrorBanner
    title="この端末に保存したグループの内容を消せませんでした"
    description="次にアプリを開いたときに、もう一度消します。"
  />
</template>
