<script setup lang="ts">
import { Lock } from "@lucide/vue";
import { computed } from "vue";
import type { AccountDeletionPrerequisite } from "../domain/group-roster";
import AppButton from "@/shared/components/AppButton.vue";
import SubPageHeader from "@/shared/components/SubPageHeader.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  prerequisite: AccountDeletionPrerequisite | undefined;
  deleting: boolean;
  /** 押せない理由（オフラインなど）。 */
  unavailableReason?: string | undefined;
}>();

const emit = defineEmits<{
  back: [];
  deleteGroup: [];
  leaveGroup: [];
  delete: [];
}>();

const GUIDES = {
  "delete-group": {
    title: "先にグループの削除が必要です",
    reason: "管理者のため",
    action: "グループを削除",
    blocked: "先にグループを削除してください",
  },
  "leave-group": {
    title: "先にグループから抜ける必要があります",
    reason: "メンバーのため",
    action: "グループから抜ける",
    blocked: "先にグループから抜けてください",
  },
} as const;

const guide = computed(() =>
  props.prerequisite === undefined || props.prerequisite === "none"
    ? undefined
    : GUIDES[props.prerequisite],
);

function act() {
  if (props.prerequisite === "delete-group") emit("deleteGroup");
  else emit("leaveGroup");
}
</script>

<template>
  <main class="account-delete" :aria-busy="props.prerequisite === undefined">
    <SubPageHeader
      title="アカウントを削除"
      back-label="戻る"
      @back="emit('back')"
    />
    <ErrorNotice :layer="0" />
    <p v-if="props.deleting" class="account-delete-status" role="status">
      削除しています
    </p>
    <template v-else-if="props.prerequisite !== undefined">
      <template v-if="guide">
        <p class="account-delete-guide">
          <Lock :size="20" aria-hidden="true" />
          <span>
            {{ guide.title }}
            <small class="account-delete-reason">{{ guide.reason }}</small>
          </span>
        </p>
        <AppButton variant="secondary" @click="act">
          {{ guide.action }}
        </AppButton>
      </template>
      <AppButton
        variant="danger"
        :unavailable-reason="guide?.blocked ?? props.unavailableReason"
        @click="emit('delete')"
      >
        アカウントを削除
      </AppButton>
    </template>
  </main>
</template>

<style scoped>
.account-delete {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: 0 var(--space-4) var(--space-6);
}

.account-delete-guide {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
  margin: 0;
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--color-muted);
  font: var(--text-button);
}

.account-delete-guide svg {
  flex: none;
  margin-top: var(--space-1);
}

.account-delete-reason {
  display: block;
  font: var(--text-caption);
  color: var(--color-text-secondary);
}

.account-delete-status {
  margin: 0;
  padding-top: var(--space-8);
  font: var(--text-list-name);
  text-align: center;
}
</style>
