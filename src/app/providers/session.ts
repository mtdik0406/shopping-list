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
} from "@/features/groups/application/membership";
import {
  groupDataOnDevice,
  type LaunchClearing,
  mayHoldGroupData,
} from "@/features/groups/domain/device-group-data";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { joinByInvitation as joinUseCase } from "@/features/invitations/application/join-by-invitation";
import type { InvitationId } from "@/features/invitations/domain/invitation";
import { restartApp } from "./restart";

// Firebase の SDK は大きいので、最初の画面の描画を待たせないよう別に読み込む。
async function appServices(): Promise<Services> {
  return (await import("./services")).appServices();
}

export type SessionPhase = "loading" | "ready" | "failed";

const FORGET_CHANNEL = "shopping-list:device-data-forgotten";

/** 先読みと操作記録をやめ、端末の記録と印を消す。操作記録には商品名が残る。 */
async function forgetDeviceRecords() {
  const services = await appServices();
  const { stopFollowing } = await import("./prefetch");
  const { clearSyncChecks } = await import("./sync-checks");
  stopFollowing();
  clearSyncChecks();
  services.device.clear();
}

/** ほかのタブが記録と印を書き戻さず、消したキャッシュを使い続けないよう、読み込み直させる。 */
function notifyOtherTabs() {
  if (typeof BroadcastChannel !== "undefined")
    new BroadcastChannel(FORGET_CHANNEL).postMessage("forgotten");
}

/** 起動時に決まるログインと所属の状態。サーバーが正本のデータは持たない。 */
export const useSessionStore = defineStore("session", () => {
  const phase = ref<SessionPhase>("loading");
  const auth = ref<AuthState>({ type: "signed-out", signInFailed: false });
  const membership = ref<Membership>({ type: "none" });
  /** 所属がなくなったのに、端末のキャッシュに残したグループの内容を消せていない（ui.md S-35・S-02）。 */
  const groupDataLeft = ref(false);
  /** 所属がなくなって反映されなかったチェックの数（ui.md S-35）。 */
  const lostChecks = ref(0);
  let launchClearing: LaunchClearing = "not-requested";

  let loading: Promise<void> | undefined;

  /** 起動して最初の画面を開く前に1回だけ読み込む。 */
  function ensureLoaded() {
    loading ??= load();
    return loading;
  }

  async function load() {
    try {
      const services = await appServices();
      launchClearing = await services.cache.clearIfRequested();
      auth.value = await resumeSession(services.auth, services.users);
      if (auth.value.type === "signed-in") {
        const uid = auth.value.user.uid;
        await applyMembership(
          await services.groups.findMembership(uid),
          await mayHoldOnDevice(uid),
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
    const { groups, cache } = await appServices();
    const uid = auth.value.user.uid;
    const result = await createGroupUseCase(groups, uid, nickname);
    if (result.ok) {
      cache.markHoldingGroupData();
      membership.value = { type: "member", groupId: result.value };
    } else if (result.error.code === "already-in-group")
      await refreshMembership();
    return result;
  }

  /** 開いている画面で読む権限がなくなったときに、所属を確かめ直す（ADR 0010）。 */
  async function refreshMembership() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const uid = auth.value.user.uid;
    await applyMembership(
      await (await appServices()).groups.confirmMembership(uid),
      await mayHoldOnDevice(uid),
    );
  }

  async function mayHoldOnDevice(uid: UserUid) {
    const { cache, device } = await appServices();
    return mayHoldGroupData({
      wasInGroup: holdsGroupData(membership.value),
      marked: cache.holdsGroupData(),
      savedLists: device.readSavedLists(uid).size,
      records: device.readRecords(uid).length,
    });
  }

  /**
   * 所属がなくなっていれば、端末に残したグループの内容を消してから反映する（FR-007、ui.md S-35）。
   * キャッシュを消すときは読み込み直し、次の起動で消してから所属を読み直すので、ここからは戻らない。
   */
  async function applyMembership(next: Membership, mayHold: boolean) {
    const { cache } = await appServices();
    const stillInGroup = holdsGroupData(next);
    switch (groupDataOnDevice(stillInGroup, mayHold, launchClearing)) {
      case "keep":
        if (stillInGroup) cache.markHoldingGroupData();
        break;
      case "clear":
        await forgetGroupRecords(next);
        if (cache.requestClear()) {
          notifyOtherTabs();
          return restartApp();
        }
        groupDataLeft.value = true;
        break;
      case "cannot-clear":
        await forgetGroupRecords(next);
        groupDataLeft.value = true;
        break;
    }
    lostChecks.value = cache.lostChecks();
    membership.value = next;
  }

  /** 外されたなら、反映されなかったチェックを数えて S-35 へ持ち越してから、記録を消す。 */
  async function forgetGroupRecords(next: Membership) {
    if (next.type === "lost" && auth.value.type === "signed-in") {
      const { cache, device } = await appServices();
      const { lostCheckCount } = await import("./sync-checks");
      cache.addLostChecks(
        lostCheckCount(device.readRecords(auth.value.user.uid)),
      );
    }
    await forgetDeviceRecords();
  }

  /**
   * 自分で抜けた・グループの削除を終えた後。サーバーの操作は終わっているので、端末の後始末に失敗しても
   * 所属のない状態へ進み、消せていないことを示す。
   */
  async function afterGroupGone() {
    try {
      await applyMembership({ type: "none" }, true);
    } catch {
      groupDataLeft.value = true;
      membership.value = { type: "none" };
    }
  }

  /** S-35 の［はじめに戻る］。端末のグループの内容は、外れたと分かったときに消している。 */
  async function leaveLostGroup() {
    if (auth.value.type !== "signed-in") throw new Error("ログインしていない");
    const { groups, cache } = await appServices();
    membership.value = await clearLostMembership(groups, auth.value.user.uid);
    cache.forgetLostChecks();
    lostChecks.value = 0;
  }

  /** グループの削除を始めた後。続きを消し終えるまで、起動すると S-33 を開く（ADR 0021、ui.md 3.3）。 */
  function groupDeletionStarted(groupId: GroupId) {
    membership.value = { type: "deleting", groupId };
  }

  /** グループの削除を終えた後。同じ書き込みが所属の印を消している（ADR 0021）。端末に残した内容を消す。 */
  async function groupDeleted() {
    await afterGroupGone();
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
    const { invitations, cache } = await appServices();
    const result = await joinUseCase(
      invitations,
      auth.value.user.uid,
      groupId,
      invitationId,
      nickname,
    );
    if (result.ok) {
      cache.markHoldingGroupData();
      membership.value = { type: "member", groupId };
    }
    return result;
  }

  /** 自分で脱退した後。脱退のトランザクションが所属の印も消す（ADR 0010）。端末に残した内容を消す。 */
  async function leftGroup() {
    await afterGroupGone();
  }

  /**
   * 端末の保存データ（Firestore のキャッシュと操作記録）を消してログアウトし、restartAt から読み込み直す。
   * 途中で失敗しても Firestore は止まっているので、成否にかかわらず読み込み直す。
   */
  async function signOut(restartAt: string) {
    try {
      await forgetDeviceRecords();
      const services = await appServices();
      // ログアウトでキャッシュを消せなかったときのため。頼みを残せなくても、所属していた印があれば、
      // 次にログインした利用者に所属がないと分かったときに消す。
      services.cache.requestClear();
      await services.auth.signOut();
    } finally {
      notifyOtherTabs();
      window.location.replace(restartAt);
    }
  }

  return {
    phase,
    auth,
    membership,
    groupDataLeft,
    lostChecks,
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

/** ほかのタブでログアウトした・グループの内容を消すことにしたら、このタブの記録と印も消し、読み込み直す。 */
export function followForgettingElsewhere() {
  if (typeof BroadcastChannel === "undefined") return;
  new BroadcastChannel(FORGET_CHANNEL).onmessage = async () => {
    try {
      await forgetDeviceRecords();
    } finally {
      window.location.reload();
    }
  };
}
