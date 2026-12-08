<script setup lang="ts">
import { CircleAlert, CloudOff, Send } from "@lucide/vue";
import UnreflectedBar from "./UnreflectedBar.vue";
import type { SyncRecord, SyncState } from "../domain/sync-record";

const props = defineProps<{ state: SyncState }>();

const emit = defineEmits<{
  acknowledge: [records: readonly SyncRecord[]];
  retry: [];
}>();
</script>

<!-- ui.md 6.1 同期状態・6.2「オフライン（保存済み）」の帯。 -->
<template>
  <div v-if="props.state.offline" class="sync-bar sync-offline" role="status">
    <CloudOff :size="20" aria-hidden="true" />
    <span class="sync-text">
      {{
        props.state.unsent > 0
          ? `オフライン（未送信 ${String(props.state.unsent)}）`
          : "オフライン"
      }}
    </span>
  </div>
  <div
    v-else-if="props.state.sending"
    class="sync-bar sync-pending"
    role="status"
  >
    <Send :size="20" aria-hidden="true" />
    <span class="sync-text">送信中…</span>
  </div>
  <div
    v-if="props.state.failed > 0"
    class="sync-bar sync-pending"
    role="status"
  >
    <CircleAlert :size="20" aria-hidden="true" />
    <span class="sync-text">{{ props.state.failed }}件 送信失敗</span>
    <button type="button" class="sync-button" @click="emit('retry')">
      再試行
    </button>
  </div>
  <UnreflectedBar
    :checks="props.state.unreflected"
    @acknowledge="(seen) => emit('acknowledge', seen)"
  />
  <UnreflectedBar
    kind="unknown"
    :checks="props.state.unknown"
    @acknowledge="(seen) => emit('acknowledge', seen)"
  />
</template>

<style scoped>
.sync-bar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--tap-min);
  margin-bottom: var(--space-2);
  padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
  border-radius: var(--radius-md);
  font: var(--text-button);
}

.sync-offline {
  background: var(--color-muted);
  color: var(--color-offline);
}

.sync-pending {
  background: var(--color-pending-soft);
  color: var(--color-on-pending);
}

.sync-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.sync-button {
  flex: none;
  min-width: var(--tap-min);
  min-height: var(--tap-min);
  padding: var(--space-1) var(--space-3);
  border: 1.5px solid currentcolor;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: var(--text-button);
  cursor: pointer;
}

.sync-button:focus-visible {
  outline: var(--focus-ring);
  outline-offset: var(--focus-offset);
}
</style>
