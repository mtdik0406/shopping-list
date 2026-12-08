<script setup lang="ts">
import { CircleAlert } from "@lucide/vue";
import { onMounted, useTemplateRef } from "vue";

// 時間で消さず、閉じる操作も持たない。読み上げは role="alert" で割り込ませず、表示したときに焦点を移して読ませる。
const props = withDefaults(
  defineProps<{
    /** 何が起きたか。 */
    title: string;
    /** なぜか、どうすればよいか。 */
    description?: string | undefined;
    /** 利用者が始めていない失敗では false にし、焦点を奪わない。 */
    focus?: boolean;
  }>(),
  { description: undefined, focus: true },
);

const root = useTemplateRef("root");
onMounted(() => {
  if (props.focus) root.value?.focus();
});
</script>

<template>
  <div ref="root" class="error-banner" tabindex="-1">
    <CircleAlert :size="24" class="error-banner-icon" aria-hidden="true" />
    <div class="error-banner-body">
      <p class="error-banner-title">{{ props.title }}</p>
      <p v-if="props.description" class="error-banner-description">
        {{ props.description }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.error-banner {
  display: flex;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1.5px solid var(--color-danger);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-on-danger-soft);
}

.error-banner:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}

.error-banner-icon {
  flex: none;
  color: var(--color-danger);
}

.error-banner-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.error-banner-title {
  margin: 0;
  font: var(--text-button);
}

.error-banner-description {
  margin: 0;
  font: var(--text-body);
}
</style>
