<script setup lang="ts">
import { computed, ref, useId } from "vue";
import AppButton from "@/shared/components/AppButton.vue";
import SubPageHeader from "@/shared/components/SubPageHeader.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

interface Contents {
  readonly lists: number;
  readonly staples: number;
  readonly stores: number;
}

const props = defineProps<{
  /** confirm は確認、deleting は削除の途中、failed は続きを消せなかった状態（ui.md S-33）。 */
  state: "confirm" | "deleting" | "failed";
  /** 読み込むまでは undefined。 */
  contents: Contents | undefined;
  /** 押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{ back: []; delete: []; retry: [] }>();

const confirmed = ref(false);
const checkId = useId();
const targetsId = useId();

function count(value: number | undefined): string {
  return value === undefined ? "" : ` ${String(value)}件`;
}

const targets = computed(() => [
  `リスト${count(props.contents?.lists)}（履歴を含む）`,
  `定番${count(props.contents?.staples)}・購入先${count(props.contents?.stores)}`,
  "メンバー・招待",
]);
</script>

<template>
  <main class="group-delete" :aria-busy="props.state === 'deleting'">
    <template v-if="props.state === 'confirm'">
      <SubPageHeader
        title="グループを削除"
        back-label="戻る"
        @back="emit('back')"
      />
      <ErrorNotice :layer="0" />
      <section class="group-delete-targets" :aria-labelledby="targetsId">
        <h2 :id="targetsId" class="group-delete-label">削除されるもの</h2>
        <ul class="group-delete-list">
          <li v-for="target in targets" :key="target">{{ target }}</li>
        </ul>
      </section>
      <label :for="checkId" class="group-delete-check">
        <input :id="checkId" v-model="confirmed" type="checkbox" />
        元に戻せないことを確認
      </label>
      <AppButton
        variant="danger"
        :unavailable-reason="
          props.unavailableReason ??
          (confirmed ? undefined : '確認にチェックを入れてください')
        "
        @click="emit('delete')"
      >
        グループを削除
      </AppButton>
    </template>
    <div v-else class="group-delete-progress">
      <p class="group-delete-status" role="status">
        {{
          props.state === "deleting"
            ? "削除しています"
            : "削除を終えられませんでした"
        }}
      </p>
      <AppButton
        v-if="props.state === 'failed'"
        variant="primary"
        :unavailable-reason="props.unavailableReason"
        @click="emit('retry')"
      >
        続きを削除
      </AppButton>
    </div>
  </main>
</template>

<style scoped>
.group-delete {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: 0 var(--space-4) var(--space-6);
}

.group-delete-targets {
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.group-delete-label {
  margin: 0 0 var(--space-2);
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.group-delete-list {
  margin: 0;
  padding-left: var(--space-5);
  font: var(--text-body);
}

.group-delete-check {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  min-height: var(--button-h);
  font: var(--text-button);
  cursor: pointer;
}

.group-delete-check input {
  flex: none;
  width: 28px;
  height: 28px;
  margin: 0;
  accent-color: var(--color-action);
}

.group-delete-progress {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  align-items: center;
  padding-top: var(--space-8);
  text-align: center;
}

.group-delete-status {
  margin: 0;
  font: var(--text-list-name);
}
</style>
