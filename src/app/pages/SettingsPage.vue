<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import type {
  GroupOverview,
  Member,
} from "@/features/groups/application/member-directory";
import { updateNickname } from "@/features/groups/application/update-nickname";
import NicknameSheet from "@/features/groups/components/NicknameSheet.vue";
import SettingsScreen from "@/features/groups/components/SettingsScreen.vue";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { showToast } from "@/shared/components/toast";
import { openCheckCount } from "../providers/sync-checks";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
// 開発用のビルドだけに含める（validation.md PoC-03）。
const RenderTimingLink = __DEV_TIMING__
  ? defineAsyncComponent(() => import("../components/RenderTimingLink.vue"))
  : undefined;

const overview = ref<GroupOverview>();
const members = ref<readonly Member[]>();
const storeCount = ref<number>();
const editingNickname = ref(false);
const confirmingLogout = ref(false);
let busy = false;

// ルートガードを通さずに描画したときは、何も購読しない。
const viewer: { uid: UserUid; groupId: GroupId } | undefined =
  session.auth.type === "signed-in" && session.membership.type === "member"
    ? { uid: session.auth.user.uid, groupId: session.membership.groupId }
    : undefined;

if (viewer) {
  const services = appServices();
  // 利用者が始めていない失敗なので、焦点を奪わない。
  const { fail, checkMembers } = useRemovalCheck(viewer.uid, () => {
    showError("読み込めませんでした", undefined, { focus: false });
  });
  const unsubscribes = [
    services.members.observeMemberUids(viewer.groupId, {
      next: (uids) => void checkMembers(uids),
      error: (error) => void fail(error),
    }),
    services.members.observeGroup(viewer.groupId, {
      next: (value) => (overview.value = value),
      error: (error) => void fail(error),
    }),
    services.members.observeMembers(viewer.groupId, {
      next: (value) => (members.value = value),
      error: (error) => void fail(error),
    }),
    services.stores.observeAll(viewer.groupId, {
      next: (value) => (storeCount.value = value.length),
      error: (error) => void fail(error),
    }),
  ];
  onBeforeUnmount(() => {
    unsubscribes.forEach((unsubscribe) => {
      unsubscribe();
    });
  });
}

const nickname = computed(
  () => members.value?.find((m) => m.uid === viewer?.uid)?.nickname,
);

async function saveNickname(input: string) {
  if (busy || !viewer) return;
  busy = true;
  clearError();
  try {
    const result = await updateNickname(
      appServices().members,
      viewer.groupId,
      viewer.uid,
      input,
    );
    if (result.ok) {
      editingNickname.value = false;
      showToast("保存しました");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError("保存できませんでした");
}

const logoutMessage = computed(() =>
  openCheckCount.value > 0
    ? `送信していないチェック ${String(openCheckCount.value)}件は失われます`
    : undefined,
);

function logout() {
  if (busy) return;
  busy = true;
  void session.signOut(router.resolve({ name: "login" }).href);
}
</script>

<template>
  <SettingsScreen
    :member-count="overview?.roster.memberUids.length"
    :store-count="storeCount"
    :nickname="nickname"
    @members="router.push({ name: 'members' })"
    @stores="router.push({ name: 'stores' })"
    @nickname="editingNickname = true"
    @logout="confirmingLogout = true"
    @delete-account="router.push({ name: 'account-delete' })"
    @data="router.push({ name: 'data' })"
  >
    <component :is="RenderTimingLink" v-if="RenderTimingLink" />
  </SettingsScreen>
  <NicknameSheet
    v-model:open="editingNickname"
    :current="nickname ?? ''"
    @save="saveNickname"
  />
  <ConfirmDialog
    v-model:open="confirmingLogout"
    title="ログアウトしますか"
    :message="logoutMessage"
    confirm-label="ログアウト"
    :danger="logoutMessage !== undefined"
    @confirm="logout"
  />
</template>
