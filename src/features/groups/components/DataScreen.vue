<script setup lang="ts">
import { MAX_GROUP_MEMBERS } from "../domain/group-roster";
import SubPageHeader from "@/shared/components/SubPageHeader.vue";

const emit = defineEmits<{ back: [] }>();

// 期限切れの宛先を消す時点は FR-006、バックアップに残る期間は NFR-006 の制約（validation.md PoC-04）。
const NOTES = [
  `リストや定番は、グループの${String(MAX_GROUP_MEMBERS)}人だけが見られます`,
  "招待の宛先のメールアドレスは、参加・取消で消します。期限が切れた宛先は、管理者がメンバーの画面を開いたとき、次の招待、グループの削除で消します",
  "アカウントを削除すると、呼び名などの個人のデータを消します。Googleのバックアップからは、消えるまで最長で約180日かかります",
  "Googleアカウントは削除しません",
];
</script>

<template>
  <main class="data">
    <SubPageHeader
      title="データの取り扱い"
      back-label="設定へ戻る"
      @back="emit('back')"
    />
    <ul class="data-notes">
      <li v-for="note in NOTES" :key="note">{{ note }}</li>
    </ul>
  </main>
</template>

<style scoped>
.data {
  padding: 0 var(--space-4) var(--space-6);
}

.data-notes {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: var(--space-3) 0 0;
  padding-left: var(--space-5);
  font: var(--text-body);
}
</style>
