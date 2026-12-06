import { defineStore } from "pinia";
import { ref } from "vue";
import type { Services } from "./services";
import type { AuthState } from "@/features/auth/application/auth-gateway";
import { resumeSession } from "@/features/auth/application/session";
import { createGroup as createGroupUseCase } from "@/features/groups/application/create-group";
import type { Membership } from "@/features/groups/application/group-repository";
import { clearLostMembership } from "@/features/groups/application/membership";

// Firebase の SDK は大きいので、最初の画面の描画を待たせないよう別に読み込む。
async function appServices(): Promise<Services> {
  return (await import("./services")).appServices();
}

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
      const services = await appServices();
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

  async function signIn() {
    return (await appServices()).auth.signInWithGoogle();
  }

  async function createGroup(nickname: string) {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const { groups } = await appServices();
    const uid = auth.value.user.uid;
    const result = await createGroupUseCase(groups, uid, nickname);
    if (result.ok) membership.value = { type: "member", groupId: result.value };
    else if (result.error.code === "already-in-group")
      membership.value = await groups.findMembership(uid);
    return result;
  }

  /** 開いている画面で読む権限がなくなったときに、所属を確かめ直す（ADR 0010）。 */
  async function refreshMembership() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    membership.value = await (
      await appServices()
    ).groups.findMembership(auth.value.user.uid);
  }

  /** S-35 の［はじめに戻る］。 */
  async function leaveLostGroup() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    membership.value = await clearLostMembership(
      (await appServices()).groups,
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
    refreshMembership,
    leaveLostGroup,
  };
});
