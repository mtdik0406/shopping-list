<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { GroupId } from "@/features/groups/domain/group-id";
import JoinScreen from "@/features/invitations/components/JoinScreen.vue";
import {
  type InvitationId,
  joinScreen,
  joinStart,
  type JoinScreen as JoinScreenState,
} from "@/features/invitations/domain/invitation";
import { clearError, showError } from "@/shared/components/error-notice";
import { appServices } from "../providers/services";
import { rememberJoin } from "../router/join-return";
import { useSessionStore } from "../providers/session";

const route = useRoute();
const router = useRouter();
const session = useSessionStore();
const services = appServices();

const groupId = String(route.params.groupId) as GroupId;
const invitationId = String(route.params.invitationId) as InvitationId;
const screen = ref<JoinScreenState>();
const initialNickname =
  session.auth.type === "signed-in"
    ? (session.auth.user.displayName ?? "")
    : "";
let busy = false;

async function readInvitation() {
  screen.value = joinScreen(
    await services.invitations.readForInvitee(groupId, invitationId),
    new Date(),
  );
}

async function start() {
  try {
    switch (joinStart(session.membership, groupId)) {
      case "open-group":
        await router.replace({ name: "lists" });
        return;
      case "other-group":
        screen.value = { type: "unavailable", reason: "other-group" };
        return;
      case "clear-lost":
        await session.leaveLostGroup();
        await readInvitation();
        return;
      case "read-invitation":
        await readInvitation();
        return;
    }
  } catch {
    await router.replace({ name: "unavailable" });
  }
}
void start();

async function join(nickname: string) {
  if (busy) return;
  busy = true;
  clearError();
  try {
    const result = await session.joinByInvitation(
      groupId,
      invitationId,
      nickname,
    );
    if (result.ok) {
      await router.replace({ name: "lists" });
      return;
    }
    if (result.error.code === "already-in-group") {
      await session.refreshMembership();
      await start();
      return;
    }
    if (result.error.code === "unavailable") {
      await readInvitation();
      // 読めても参加できなかった（ほかの人が先に参加した、取り消された直後など）。
      if (screen.value?.type === "joinable")
        screen.value = { type: "unavailable", reason: "unreadable" };
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError("参加できませんでした");
}

async function leave() {
  if (
    screen.value?.type === "unavailable" &&
    screen.value.reason === "other-group"
  ) {
    await router.replace({ name: "lists" });
    return;
  }
  if (busy) return;
  busy = true;
  // 違うアカウントでログインしていた人が、ログインし直した後に同じリンクを開けるようにする。
  if (screen.value?.type !== "unavailable" || screen.value.reason !== "expired")
    rememberJoin(route.fullPath);
  void session.signOut(router.resolve({ name: "login" }).href);
}
</script>

<template>
  <JoinScreen
    :screen="screen"
    :initial-nickname="initialNickname"
    @join="join"
    @leave="leave"
  />
</template>
