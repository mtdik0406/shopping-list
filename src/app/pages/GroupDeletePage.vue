<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { isNavigationFailure, useRouter } from "vue-router";
import {
  deletionProgressAfterFailure,
  finishGroupDeletion,
  groupDeletionStage,
  startGroupDeletion,
} from "@/features/groups/application/delete-group";
import type { GroupContents } from "@/features/groups/application/group-repository";
import GroupDeleteScreen from "@/features/groups/components/GroupDeleteScreen.vue";
import {
  canDeleteGroup,
  type GroupRoster,
} from "@/features/groups/domain/group-roster";
import { clearError, showError } from "@/shared/components/error-notice";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
const services = appServices();
const offline = useOffline();

// ルートガードが、所属中の利用者と、グループの削除中の利用者だけを通す。
if (
  session.auth.type !== "signed-in" ||
  (session.membership.type !== "member" &&
    session.membership.type !== "deleting")
)
  throw new Error("所属していない利用者がグループの削除を開いた");
const viewerUid = session.auth.user.uid;
const groupId = session.membership.groupId;

const NOT_ADMIN = "管理者だけがグループを削除できます";

const stage = groupDeletionStage(session.membership);
const state = ref<"confirm" | "deleting" | "failed">(
  stage === "continue" ? "deleting" : "confirm",
);
const roster = ref<GroupRoster>();
const contents = ref<GroupContents>();
let stopObserving: (() => void) | undefined;

if (stage === "confirm") {
  // 利用者が始めていない失敗なので、焦点を奪わない。
  const { fail } = useRemovalCheck(viewerUid, () => {
    showError("読み込めませんでした", undefined, { focus: false });
  });
  stopObserving = services.members.observeGroup(groupId, {
    next: (overview) => {
      if (canDeleteGroup(overview.roster, viewerUid)) {
        roster.value = overview.roster;
        return;
      }
      // 移った先の画面に出す。画面を移ると通知は消える。
      void router.replace({ name: "settings" }).then((failure) => {
        if (!isNavigationFailure(failure))
          showError(NOT_ADMIN, undefined, { focus: false });
      });
    },
    error: (error) => void fail(error),
  });
  services.groups.countContents(groupId).then(
    (value) => (contents.value = value),
    // オフラインなどで数えられなければ、件数を出さずに確認する。削除はオンラインでしかできない。
    () => undefined,
  );
} else {
  // 止まった削除の続き（ADR 0021、ui.md 3.3）。
  void run();
}

onBeforeUnmount(() => stopObserving?.());

async function run() {
  state.value = "deleting";
  clearError();
  try {
    if (groupDeletionStage(session.membership) === "confirm") {
      const current = roster.value;
      if (!current) throw new Error("グループを読み込む前に削除した");
      const started = await startGroupDeletion(
        services.groups,
        groupId,
        current,
        viewerUid,
      );
      if (!started.ok) {
        const failure = await router.replace({ name: "settings" });
        if (!isNavigationFailure(failure)) showError(NOT_ADMIN);
        return;
      }
      stopObserving?.();
      stopObserving = undefined;
      session.groupDeletionStarted(groupId);
    }
    await finishGroupDeletion(services.groups, groupId, viewerUid);
  } catch {
    await recover();
    return;
  }
  // 消し終えた後の端末の後始末は、失敗しても削除は変わらないので、session が示す。
  await session.groupDeleted();
  await router.replace({ name: "welcome" });
}

/** 消し終えたかを所属の印で確かめ直す。所属がなくなれば、読み直しが端末のグループの内容も消している。 */
async function recover() {
  try {
    await session.refreshMembership();
  } catch {
    // 確かめられなければ、消し終えていないものとして示す。
  }
  switch (deletionProgressAfterFailure(session.membership)) {
    case "finished":
      await router.replace({ name: "welcome" });
      return;
    case "not-started":
      state.value = "confirm";
      showError("削除できませんでした");
      return;
    case "unfinished":
      state.value = "failed";
  }
}
</script>

<template>
  <GroupDeleteScreen
    :state="state"
    :contents="contents"
    :unavailable-reason="offline ? OFFLINE_REASON : undefined"
    @back="router.push({ name: 'account-delete' })"
    @delete="run"
    @retry="run"
  />
</template>
