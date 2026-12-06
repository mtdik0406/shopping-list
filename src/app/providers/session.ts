import { defineStore } from "pinia";
import { ref } from "vue";
import { appServices } from "./services";
import type { AuthState } from "@/features/auth/application/auth-gateway";
import { resumeSession } from "@/features/auth/application/session";
import { createGroup as createGroupUseCase } from "@/features/groups/application/create-group";
import type { Membership } from "@/features/groups/application/group-repository";
import { clearLostMembership } from "@/features/groups/application/membership";

export type SessionPhase = "loading" | "ready" | "failed";

/** 起動時に決まるログインと所属の状態。サーバーが正本のデータは持たない。 */
export const useSessionStore = defineStore("session", () => {
  const phase = ref<SessionPhase>("loading");
  const auth = ref<AuthState>({ type: "signed-out", signInFailed: false });
  const membership = ref<Membership>({ type: "none" });

  let loading: Promise<void> | undefined;

  /** 起動して最初の画面を開く前に1回だけ読み込む。 */
  function ensureLoaded() {
    loading ??= load();
    return loading;
  }

  async function load() {
    try {
      const services = appServices();
      auth.value = await resumeSession(services.auth, services.users);
      if (auth.value.type === "signed-in")
        membership.value = await services.groups.findMembership(
          auth.value.user.uid,
        );
      phase.value = "ready";
    } catch {
      phase.value = "failed";
    }
  }

  function signIn() {
    return appServices().auth.signInWithGoogle();
  }

  async function createGroup(nickname: string) {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const { groups } = appServices();
    const uid = auth.value.user.uid;
    const result = await createGroupUseCase(groups, uid, nickname);
    if (result.ok) membership.value = { type: "member", groupId: result.value };
    else if (result.error.code === "already-in-group")
      membership.value = await groups.findMembership(uid);
    return result;
  }

  /** S-35 の［はじめに戻る］。 */
  async function leaveLostGroup() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    membership.value = await clearLostMembership(
      appServices().groups,
      auth.value.user.uid,
    );
  }

  return {
    phase,
    auth,
    membership,
    ensureLoaded,
    signIn,
    createGroup,
    leaveLostGroup,
  };
});
