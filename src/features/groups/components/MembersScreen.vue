<script setup lang="ts">
import { ChevronLeft } from "@lucide/vue";
import { computed } from "vue";
import {
  canLeaveGroup,
  type GroupRoster,
  MAX_GROUP_MEMBERS,
  removableMember,
} from "../domain/group-roster";
import type { UserUid } from "../domain/user-uid";
import AppButton from "@/shared/components/AppButton.vue";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  roster: GroupRoster | undefined;
  members: readonly { readonly uid: UserUid; readonly nickname: string }[];
  viewerUid: UserUid;
  failed: boolean;
}>();

const emit = defineEmits<{
  back: [];
  remove: [uid: UserUid];
  leave: [];
  reload: [];
}>();

// 管理者を先に並べ、自分は「自分」、相手は呼び名で示す（ui.md 第4章）。
const rows = computed(() => {
  const roster = props.roster;
  if (!roster) return [];
  const removable = removableMember(roster, props.viewerUid);
  return roster.memberUids.map((uid) => ({
    uid,
    name:
      uid === props.viewerUid
        ? "自分"
        : (props.members.find((m) => m.uid === uid)?.nickname ?? ""),
    admin: uid === roster.adminUid,
    removable: uid === removable,
  }));
});

const canLeave = computed(
  () =>
    props.roster !== undefined && canLeaveGroup(props.roster, props.viewerUid),
);
</script>

<template>
  <main class="members" :aria-busy="!props.roster && !props.failed">
    <header class="members-top">
      <button
        type="button"
        class="members-back"
        aria-label="設定へ戻る"
        @click="emit('back')"
      >
        <ChevronLeft :size="24" aria-hidden="true" />
      </button>
      <h1 class="members-title">メンバー</h1>
      <span v-if="props.roster" class="members-count">
        {{ props.roster.memberUids.length }}/{{ MAX_GROUP_MEMBERS }}人
      </span>
    </header>
    <ErrorNotice :layer="0" />
    <div v-if="props.failed" class="members-failed">
      <p class="members-text">読み込めませんでした</p>
      <AppButton variant="secondary" @click="emit('reload')">
        再読み込み
      </AppButton>
    </div>
    <template v-else-if="props.roster">
      <ul class="members-rows">
        <li v-for="row in rows" :key="row.uid" class="members-row">
          <span class="members-name">
            {{ row.name }}
            <small v-if="row.admin" class="members-role">管理者</small>
          </span>
          <AppButton
            v-if="row.removable"
            variant="secondary"
            @click="emit('remove', row.uid)"
          >
            外す
          </AppButton>
        </li>
      </ul>
      <slot />
      <AppButton v-if="canLeave" variant="secondary" @click="emit('leave')">
        グループから抜ける
      </AppButton>
    </template>
  </main>
</template>

<style scoped>
.members {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: 0 var(--space-4) var(--space-6);
}

.members-top {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: 56px;
  margin: 0 calc(-1 * var(--space-2));
  padding: var(--space-5) 0 var(--space-1);
}

.members-back {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--tap-min);
  height: var(--tap-min);
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.members-back:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.members-title {
  flex: 1 1 auto;
  margin: 0;
  font: var(--text-list-name);
}

.members-count {
  padding-right: var(--space-2);
  font: var(--text-body);
  color: var(--color-text-secondary);
}

.members-failed {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
}

.members-text {
  margin: 0;
  font: var(--text-body);
}

.members-rows {
  margin: 0;
  padding: 0;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  list-style: none;
}

.members-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  min-height: var(--row-min-h);
  padding: var(--space-2) var(--space-4);
}

.members-row + .members-row {
  border-top: 1px solid var(--color-separator);
}

.members-name {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  font: var(--text-item);
  overflow-wrap: anywhere;
}

.members-role {
  font: var(--text-caption);
  color: var(--color-text-secondary);
}
</style>
