import { defineStore } from "pinia";
import { ref, watch } from "vue";
import type { Services } from "./services";
import type { AuthState } from "@/features/auth/application/auth-gateway";
import { deleteAccount as deleteAccountUseCase } from "@/features/auth/application/delete-account";
import { resumeSession } from "@/features/auth/application/session";
import { createGroup as createGroupUseCase } from "@/features/groups/application/create-group";
import type { Membership } from "@/features/groups/application/group-repository";
import {
  clearLostMembership,
  holdsGroupData,
  shouldForgetGroupData,
} from "@/features/groups/application/membership";
import type { GroupId } from "@/features/groups/domain/group-id";
import { joinByInvitation as joinUseCase } from "@/features/invitations/application/join-by-invitation";
import type { InvitationId } from "@/features/invitations/domain/invitation";

// Firebase の SDK は大きいので、最初の画面の描画を待たせないよう別に読み込む。
async function appServices(): Promise<Services> {
  return (await import("./services")).appServices();
}

export type SessionPhase = "loading" | "ready" | "failed";

const SIGN_OUT_CHANNEL = "shopping-list:sign-out";

/** 先読みと操作記録をやめ、端末の記録と印を消す。操作記録には商品名が残る。 */
async function forgetDeviceRecords() {
  const services = await appServices();
  const { stopFollowing } = await import("./prefetch");
  const { clearSyncChecks } = await import("./sync-checks");
  stopFollowing();
  clearSyncChecks();
  services.device.clear();
}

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
      if (auth.value.type === "signed-in") {
        const uid = auth.value.user.uid;
        const leftOnDevice =
          services.device.readSavedLists(uid).size > 0 ||
          services.device.readRecords(uid).length > 0;
        await applyMembership(
          await services.groups.findMembership(uid),
          leftOnDevice,
        );
      }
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
    await applyMembership(
      await (await appServices()).groups.confirmMembership(auth.value.user.uid),
      holdsGroupData(membership.value),
    );
  }

  /** 所属がなくなっていれば、端末に残したグループの内容を消してから反映する（ui.md S-35）。 */
  async function applyMembership(next: Membership, hadGroup: boolean) {
    if (shouldForgetGroupData(next, hadGroup)) await forgetDeviceRecords();
    membership.value = next;
  }

  /** S-35 の［はじめに戻る］。端末に残したグループの内容を消す（ui.md S-35）。 */
  async function leaveLostGroup() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    await forgetDeviceRecords();
    membership.value = await clearLostMembership(
      (await appServices()).groups,
      auth.value.user.uid,
    );
  }

  /** グループの削除を始めた後。続きを消し終えるまで、起動すると S-33 を開く（ADR 0021、ui.md 3.3）。 */
  function groupDeletionStarted(groupId: GroupId) {
    membership.value = { type: "deleting", groupId };
  }

  /** グループの削除を終えた後。同じ書き込みが所属の印を消している（ADR 0021）。端末に残した内容を消す。 */
  async function groupDeleted() {
    await forgetDeviceRecords();
    membership.value = { type: "none" };
  }

  /** アカウントの削除の前に、Google の画面でログインし直す（FR-009）。 */
  async function reauthenticate() {
    await (await appServices()).auth.reauthenticate();
  }

  async function takeReauthentication() {
    return (await appServices()).auth.takeReauthentication();
  }

  /**
   * アカウントの削除（FR-009）。消し終えたら、ログアウトと同じく端末の保存データを消して restartAt から読み込み直す。
   * 失敗したら投げ、端末のデータは消さない。
   */
  async function deleteAccount(restartAt: string) {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const services = await appServices();
    await deleteAccountUseCase(
      services.auth,
      services.users,
      auth.value.user.uid,
    );
    await signOut(restartAt);
  }

  /** 招待による参加（FR-005）。 */
  async function joinByInvitation(
    groupId: GroupId,
    invitationId: InvitationId,
    nickname: string,
  ) {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const { invitations } = await appServices();
    const result = await joinUseCase(
      invitations,
      auth.value.user.uid,
      groupId,
      invitationId,
      nickname,
    );
    if (result.ok) membership.value = { type: "member", groupId };
    return result;
  }

  /** 自分で脱退した後。脱退のトランザクションが所属の印も消す（ADR 0010）。 */
  function leftGroup() {
    membership.value = { type: "none" };
  }

  /**
   * 端末の保存データ（Firestore のキャッシュと操作記録）を消してログアウトし、restartAt から読み込み直す。
   * 途中で失敗しても Firestore は止まっているので、成否にかかわらず読み込み直す。
   */
  async function signOut(restartAt: string) {
    try {
      await forgetDeviceRecords();
      await (await appServices()).auth.signOut();
    } finally {
      // ほかのタブが記録と印を書き戻さないよう、ログアウトの後に知らせる。
      if (typeof BroadcastChannel !== "undefined")
        new BroadcastChannel(SIGN_OUT_CHANNEL).postMessage("signed-out");
      window.location.replace(restartAt);
    }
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
    joinByInvitation,
    leftGroup,
    groupDeletionStarted,
    groupDeleted,
    reauthenticate,
    takeReauthentication,
    deleteAccount,
    signOut,
  };
});

/** 所属している間は、オフラインで開けるよう利用中のリストを先読みする（requirements.md 第2章）。 */
export function prefetchWhileMember(
  session: ReturnType<typeof useSessionStore>,
) {
  watch(
    () =>
      [
        session.auth.type === "signed-in" ? session.auth.user.uid : undefined,
        session.membership.type === "member"
          ? session.membership.groupId
          : undefined,
      ] as const,
    async ([uid, groupId]) => {
      (await import("./prefetch")).followGroup(uid, groupId);
    },
  );
}

/** ほかのタブでログアウトしたら、このタブの記録と印も消し、ログアウトした状態で読み込み直す。 */
export function followSignOutElsewhere() {
  if (typeof BroadcastChannel === "undefined") return;
  new BroadcastChannel(SIGN_OUT_CHANNEL).onmessage = async () => {
    try {
      await forgetDeviceRecords();
    } finally {
      window.location.reload();
    }
  };
}
