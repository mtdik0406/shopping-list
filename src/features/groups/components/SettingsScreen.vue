<script setup lang="ts">
import { ChevronRight } from "@lucide/vue";
import { MAX_GROUP_MEMBERS } from "../domain/group-roster";
import ErrorNotice from "@/shared/components/ErrorNotice.vue";

const props = defineProps<{
  /** 読み込むまでは undefined。 */
  memberCount: number | undefined;
  /** 読み込むまでは undefined。 */
  storeCount: number | undefined;
  nickname: string | undefined;
}>();

const emit = defineEmits<{
  members: [];
  stores: [];
  nickname: [];
  logout: [];
  deleteAccount: [];
  data: [];
}>();
</script>

<template>
  <main class="settings">
    <h1 class="settings-title">設定</h1>
    <ErrorNotice :layer="0" />
    <h2 class="settings-section">グループ</h2>
    <ul class="settings-rows">
      <li>
        <button type="button" class="settings-row" @click="emit('members')">
          <span class="settings-row-label">メンバー</span>
          <span v-if="props.memberCount !== undefined" class="settings-value">
            {{ props.memberCount }}/{{ MAX_GROUP_MEMBERS }}人
          </span>
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
      </li>
      <li>
        <button type="button" class="settings-row" @click="emit('stores')">
          <span class="settings-row-label">購入先</span>
          <span v-if="props.storeCount !== undefined" class="settings-value">
            {{ props.storeCount }}件
          </span>
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <h2 class="settings-section">アカウント</h2>
    <ul class="settings-rows">
      <li>
        <button type="button" class="settings-row" @click="emit('nickname')">
          <span class="settings-row-label">呼び名</span>
          <span class="settings-value">{{ props.nickname ?? "" }}</span>
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
      </li>
      <li>
        <button type="button" class="settings-row" @click="emit('logout')">
          <span class="settings-row-label">ログアウト</span>
        </button>
      </li>
      <li>
        <button
          type="button"
          class="settings-row"
          @click="emit('deleteAccount')"
        >
          <span class="settings-row-label">アカウントを削除</span>
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <ul class="settings-rows settings-rows-separate">
      <li>
        <button type="button" class="settings-row" @click="emit('data')">
          <span class="settings-row-label">データの取り扱い</span>
          <ChevronRight :size="20" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </main>
</template>

<style scoped>
.settings {
  padding: var(--space-6) var(--space-4);
}

.settings-title {
  margin: 0 0 var(--space-5);
  font: var(--text-display);
}

.settings-section {
  margin: var(--space-5) 0 var(--space-2);
  font: var(--text-label);
  color: var(--color-text-secondary);
}

.settings-rows {
  margin: 0;
  padding: 0;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  list-style: none;
}

.settings-rows-separate {
  margin-top: var(--space-5);
}

.settings-row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  width: 100%;
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border: 0;
  background: transparent;
  color: var(--color-text);
  font: var(--text-body);
  text-align: left;
  cursor: pointer;
}

.settings-row:focus-visible {
  outline: var(--focus-ring);
  outline-offset: calc(-1 * var(--focus-offset));
}

.settings-rows li + li .settings-row {
  border-top: 1px solid var(--color-separator);
}

.settings-row-label {
  flex: 1 1 auto;
}

.settings-value {
  min-width: 0;
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}
</style>
