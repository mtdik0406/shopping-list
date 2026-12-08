<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import {
  finishGroupDeletion,
  startGroupDeletion,
} from "@/features/groups/application/delete-group";
import type { GroupContents } from "@/features/groups/application/group-repository";
import GroupDeleteScreen from "@/features/groups/components/GroupDeleteScreen.vue";
import {
  canDeleteGroup,
  type GroupRoster,
} from "@/features/groups/domain/group-roster";
import { showToast } from "@/shared/components/toast";
import { OFFLINE_REASON, useOffline } from "../providers/connectivity";
import { useRemovalCheck } from "../providers/removal";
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

const state = ref<"confirm" | "deleting" | "failed">(
  session.membership.type === "deleting" ? "deleting" : "confirm",
);
const roster = ref<GroupRoster>();
const contents = ref<GroupContents>();
let stopObserving: (() => void) | undefined;

if (state.value === "confirm") {
  const { fail } = useRemovalCheck(viewerUid, () => {
    showToast("読み込めませんでした");
  });
  stopObserving = services.members.observeGroup(groupId, {
    next: (overview) => {
      if (canDeleteGroup(overview.roster, viewerUid))
        roster.value = overview.roster;
      else void router.replace({ name: "settings" });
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
  try {
    if (session.membership.type === "member") {
      const current = roster.value;
      if (!current) throw new Error("グループを読み込む前に削除した");
      const started = await startGroupDeletion(
        services.groups,
        groupId,
        current,
        viewerUid,
      );
      if (!started.ok) {
        await router.replace({ name: "settings" });
        return;
      }
      stopObserving?.();
      stopObserving = undefined;
      session.groupDeletionStarted(groupId);
    }
    await finishGroupDeletion(services.groups, groupId, viewerUid);
    await session.groupDeleted();
    await router.replace({ name: "welcome" });
  } catch {
    await recover();
  }
}

/** 消し終えたかを所属の印で確かめ直す。別の端末で先に消し終えていれば、印はもうない。 */
async function recover() {
  try {
    await session.refreshMembership();
  } catch {
    // 確かめられなければ、消し終えていないものとして示す。
  }
  switch (session.membership.type) {
    case "none":
      await session.groupDeleted();
      await router.replace({ name: "welcome" });
      return;
    case "member":
      state.value = "confirm";
      showToast("削除できませんでした");
      return;
    default:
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
