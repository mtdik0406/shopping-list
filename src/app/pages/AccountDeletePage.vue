<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { stepAfterReauthentication } from "@/features/auth/application/delete-account";
import AccountDeleteScreen from "@/features/groups/components/AccountDeleteScreen.vue";
import {
  type AccountDeletionPrerequisite,
  accountDeletionPrerequisite,
} from "@/features/groups/domain/group-roster";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
const offline = useOffline();

// ルートガードが、所属中と未所属の利用者だけを通す。
if (session.auth.type !== "signed-in")
  throw new Error("ログインしていない利用者がアカウントの削除を開いた");
const viewerUid = session.auth.user.uid;
const membership = session.membership;

const prerequisite = ref<AccountDeletionPrerequisite>();
const deleting = ref(false);
const confirming = ref(false);

if (membership.type === "member") {
  // 所属中は削除できないので、ログインし直して戻った印があっても使わずに捨てる。
  void session.takeReauthentication();
  // 利用者が始めていない失敗なので、焦点を奪わない。
  const { fail, checkMembers } = useRemovalCheck(viewerUid, () => {
    showError("読み込めませんでした", undefined, { focus: false });
  });
  const stop = appServices().members.observeGroup(membership.groupId, {
    next: (overview) => {
      void checkMembers(overview.roster.memberUids);
      prerequisite.value = accountDeletionPrerequisite(
        overview.roster,
        viewerUid,
      );
    },
    error: (error) => void fail(error),
  });
  onBeforeUnmount(stop);
} else {
  prerequisite.value = accountDeletionPrerequisite(undefined, viewerUid);
  void continueAfterReauthentication();
}

/** Google の画面でログインし直して戻ったら、確認済みなので続けて削除する（FR-009）。 */
async function continueAfterReauthentication() {
  switch (stepAfterReauthentication(await session.takeReauthentication())) {
    case "delete":
      await remove();
      return;
    case "notify-failed":
      showError("本人を確かめられませんでした");
      return;
    case "none":
      return;
  }
}

async function reauthenticate() {
  clearError();
  try {
    await session.reauthenticate();
  } catch {
    showError("削除できませんでした");
  }
}

async function remove() {
  deleting.value = true;
  clearError();
  try {
    await session.deleteAccount(router.resolve({ name: "login" }).href);
  } catch {
    deleting.value = false;
    showError("削除できませんでした");
  }
}

function back() {
  void router.push({
    name: membership.type === "member" ? "settings" : "welcome",
  });
}
</script>

<template>
  <AccountDeleteScreen
    :prerequisite="prerequisite"
    :deleting="deleting"
    :unavailable-reason="offline ? OFFLINE_REASON : undefined"
    @back="back"
    @delete-group="router.push({ name: 'group-delete' })"
    @leave-group="router.push({ name: 'members' })"
    @delete="confirming = true"
  />
  <ConfirmDialog
    v-model:open="confirming"
    title="アカウントを削除しますか"
    message="Googleでログインし直した後に削除し、元に戻せません"
    confirm-label="削除する"
    danger
    @confirm="reauthenticate"
  />
</template>
