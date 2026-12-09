<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import {
  type NetworkCondition,
  RUNS_PER_CONDITION,
  summarizeTimings,
  type TimingKind,
} from "@/features/shopping-lists/domain/render-timing";
import AppButton from "@/shared/components/AppButton.vue";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import SubPageHeader from "@/shared/components/SubPageHeader.vue";
import { useRenderTiming } from "../providers/render-timing";

// 開発用のビルドだけの画面（validation.md PoC-03）。
const router = useRouter();
const { current, setNetwork, clear } = useRenderTiming();
const confirmingClear = ref(false);

const KIND_LABELS: Record<TimingKind, string> = {
  list: "リストの表示",
  check: "購入チェック",
};
const NETWORKS: readonly { key: NetworkCondition; label: string }[] = [
  { key: "normal", label: "通常" },
  { key: "slow", label: "低速" },
];
const networkLabel = (key: NetworkCondition) =>
  NETWORKS.find((n) => n.key === key)?.label ?? "";

const summaries = computed(() => summarizeTimings(current.value.samples));
</script>

<template>
  <main class="timing">
    <SubPageHeader
      title="画面反映の時間（開発用）"
      back-label="設定へ戻る"
      @back="router.push({ name: 'settings' })"
    />
    <h2 class="timing-heading">回線</h2>
    <div class="timing-networks" role="group" aria-label="回線">
      <button
        v-for="network in NETWORKS"
        :key="network.key"
        type="button"
        class="timing-network"
        :class="{
          'timing-network-on': network.key === current.network,
        }"
        :aria-pressed="network.key === current.network"
        @click="setNetwork(network.key)"
      >
        {{ network.label }}
      </button>
    </div>
    <h2 class="timing-heading">記録</h2>
    <ul v-if="summaries.length > 0" class="timing-rows">
      <li
        v-for="s in summaries"
        :key="`${s.kind}/${String(s.itemCount)}/${s.network}/${String(s.first)}`"
        class="timing-row"
      >
        <p class="timing-condition">
          {{ KIND_LABELS[s.kind] }}・{{ s.itemCount }}商品・{{
            networkLabel(s.network)
          }}・{{ s.first ? "初回" : "ウォーム" }}
        </p>
        <dl class="timing-values">
          <div>
            <dt>回数</dt>
            <dd>{{ s.count }}/{{ RUNS_PER_CONDITION }}</dd>
          </div>
          <div>
            <dt>中央値</dt>
            <dd>{{ s.median }}ms</dd>
          </div>
          <div>
            <dt>p95</dt>
            <dd>{{ s.p95 }}ms</dd>
          </div>
          <div>
            <dt>最大</dt>
            <dd>{{ s.max }}ms</dd>
          </div>
        </dl>
      </li>
    </ul>
    <p v-else class="timing-empty">記録なし</p>
    <AppButton
      v-if="summaries.length > 0"
      variant="danger"
      class="timing-clear"
      @click="confirmingClear = true"
    >
      記録を消す
    </AppButton>
  </main>
  <ConfirmDialog
    v-model:open="confirmingClear"
    title="記録を消しますか"
    confirm-label="消す"
    danger
    @confirm="clear"
  />
</template>

<style scoped>
.timing {
  padding: 0 var(--space-4) var(--space-6);
}

.timing-heading {
  margin: var(--space-5) 0 var(--space-2);
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.timing-networks {
  display: flex;
  gap: var(--space-1);
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}

.timing-network {
  flex: 1 1 0;
  min-width: 0;
  min-height: var(--tap-min);
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font: var(--text-button);
  overflow-wrap: anywhere;
  cursor: pointer;
}

.timing-network:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.timing-network-on {
  box-shadow: inset 0 0 0 2px var(--color-action);
  background: var(--color-surface);
  color: var(--color-text);
}

.timing-rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.timing-row {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.timing-condition {
  margin: 0 0 var(--space-2);
  font: var(--text-body);
  font-weight: 700;
  overflow-wrap: anywhere;
}

.timing-values {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin: 0;
  font: var(--text-body);
  font-variant-numeric: tabular-nums;
}

.timing-values dt {
  font: var(--text-caption);
  color: var(--color-text-secondary);
}

.timing-values dd {
  margin: 0;
}

.timing-empty {
  margin: 0;
  font: var(--text-body);
  color: var(--color-text-secondary);
}

.timing-clear {
  margin-top: var(--space-5);
}
</style>
