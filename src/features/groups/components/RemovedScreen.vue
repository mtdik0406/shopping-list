<script setup lang="ts">
import AppButton from "@/shared/components/AppButton.vue";
import ErrorBanner from "@/shared/components/ErrorBanner.vue";

defineProps<{
  /** 端末に保存したグループの内容を消せていない。 */
  dataLeft: boolean;
  /** 所属がなくなって反映されなかったチェックの数。 */
  lostChecks: number;
}>();
defineEmits<{ back: [] }>();
</script>

<template>
  <main class="removed">
    <h1 class="removed-title">グループから外れました</h1>
    <p v-if="lostChecks > 0">
      送信できなかったチェック {{ lostChecks }}件は反映されていません
    </p>
    <ErrorBanner
      v-if="dataLeft"
      title="この端末に保存したグループの内容を消せませんでした"
      description="次にアプリを開いたときに、もう一度消します。"
    />
    <AppButton variant="primary" @click="$emit('back')">
      はじめに戻る
    </AppButton>
  </main>
</template>

<style scoped>
.removed {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-8) var(--space-4);
}

.removed-title {
  margin: 0;
  font: var(--text-display);
}
</style>
