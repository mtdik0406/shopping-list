<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  leaveGroup,
  removeMember,
} from "@/features/groups/application/leave-or-remove";
import type {
  GroupOverview,
  Member,
} from "@/features/groups/application/member-directory";
import MembersScreen from "@/features/groups/components/MembersScreen.vue";
import type { GroupId } from "@/features/groups/domain/group-id";
import { isGroupAdmin } from "@/features/groups/domain/group-roster";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { createInvitation } from "@/features/invitations/application/create-invitation";
import InvitationPanel from "@/features/invitations/components/InvitationPanel.vue";
import { invitationMailto } from "@/features/invitations/components/invitation-mail";
import {
  type Invitation,
  type InvitationId,
  invitationExpiresAt,
  invitationPanel,
} from "@/features/invitations/domain/invitation";
import ConfirmDialog from "@/shared/components/ConfirmDialog.vue";
import { clearError, showError } from "@/shared/components/error-notice";
import { showToast } from "@/shared/components/toast";
import { useRemovalCheck } from "../composables/removal";
import { appServices } from "../providers/services";
import { useSessionStore } from "../providers/session";

const session = useSessionStore();
const router = useRouter();
const services = appServices();

// ルートガードが所属中の利用者だけを通す。
if (session.auth.type !== "signed-in" || session.membership.type !== "member")
  throw new Error("所属していない利用者がメンバーの画面を開いた");
const viewer = {
  uid: session.auth.user.uid,
  email: session.auth.user.email,
};
const groupId: GroupId = session.membership.groupId;

const attempt = ref(0);
const failed = ref(false);
const overview = ref<GroupOverview>();
const members = ref<readonly Member[]>([]);
// undefined は読み込み中。null は招待がない。
const invitation = ref<Invitation | null>();
const now = ref(new Date());
let busy = false;

const { fail, checkMembers } = useRemovalCheck(viewer.uid, () => {
  failed.value = true;
});

watch(
  attempt,
  (_, __, onCleanup) => {
    failed.value = false;
    overview.value = undefined;
    const unsubscribes = [
      services.members.observeMemberUids(groupId, {
        next: (uids) => void checkMembers(uids),
        error: (error) => void fail(error),
      }),
      services.members.observeGroup(groupId, {
        next: (value) => (overview.value = value),
        error: (error) => void fail(error),
      }),
      services.members.observeMembers(groupId, {
        next: (value) => (members.value = value),
        error: (error) => void fail(error),
      }),
    ];
    onCleanup(() => {
      unsubscribes.forEach((unsubscribe) => {
        unsubscribe();
      });
    });
  },
  { immediate: true },
);

const isAdmin = computed(
  () =>
    overview.value !== undefined &&
    isGroupAdmin(overview.value.roster, viewer.uid),
);

// 招待は管理者だけが読める（architecture.md 第7章）。管理者でなければ undefined、招待がなければ null。
const readableInvitationId = computed((): InvitationId | null | undefined => {
  if (!isAdmin.value) return undefined;
  const id = overview.value?.activeInvitationId ?? null;
  return id === null ? null : (id as InvitationId);
});
watch(
  readableInvitationId,
  (id, _, onCleanup) => {
    invitation.value = id === null ? null : undefined;
    if (id === null || id === undefined) return;
    onCleanup(
      services.invitations.observe(groupId, id, {
        next: (value) => (invitation.value = value),
        error: (error) => void fail(error),
      }),
    );
  },
  { immediate: true },
);

// 期限の表示を切り替えるため、時刻を読み直す。
const timer = setInterval(() => {
  now.value = new Date();
}, 30_000);
onBeforeUnmount(() => {
  clearInterval(timer);
});

// サーバーが宛先の消去を拒否した招待（端末の時刻が進んでいる）。
const stillValid = ref(new Set<InvitationId>());

const panel = computed(() =>
  overview.value && isAdmin.value && invitation.value !== undefined
    ? invitationPanel(
        overview.value.roster,
        invitation.value,
        now.value,
        invitation.value !== null && stillValid.value.has(invitation.value.id),
      )
    : ({ type: "hidden" } as const),
);

// 期限が切れた招待の宛先は、管理者がこの画面を開いたときに消す（FR-006）。期限の判定はサーバーの時刻による。
const erasing = new Set<InvitationId>();
watch(panel, async (value) => {
  if (value.type !== "can-invite" || value.eraseExpired === null) return;
  const id = value.eraseExpired;
  if (erasing.has(id)) return;
  erasing.add(id);
  try {
    const result = await services.invitations.eraseExpiredInvitee(groupId, id);
    if (!result.ok) stillValid.value = new Set(stillValid.value).add(id);
  } catch {
    // 通信の不調などは、次に時刻を読み直したときに試し直す。
    erasing.delete(id);
  }
});

function invitationUrl(id: InvitationId): string {
  return new URL(
    router.resolve({ name: "join", params: { groupId, invitationId: id } })
      .href,
    window.location.origin,
  ).href;
}

function openMail(email: string, id: InvitationId, expiresAt: Date) {
  window.location.href = invitationMailto(email, invitationUrl(id), expiresAt);
}

const INVITE_FAILED = "招待を作成できませんでした";

async function create(email: string) {
  if (busy || !overview.value) return;
  busy = true;
  clearError();
  try {
    const result = await createInvitation(
      services.invitations,
      groupId,
      overview.value.roster,
      viewer,
      email,
    );
    if (result.ok) {
      openMail(
        email,
        result.value.id,
        invitationExpiresAt(result.value.createdAt),
      );
      return;
    }
    if (result.error.code === "invitation-exists") {
      if (invitation.value)
        stillValid.value = new Set(stillValid.value).add(invitation.value.id);
      showError(INVITE_FAILED, "有効な招待があります");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError(INVITE_FAILED);
}

function sendMail() {
  if (panel.value.type !== "active") return;
  openMail(panel.value.inviteeEmail, panel.value.id, panel.value.expiresAt);
}

async function copyLink() {
  if (panel.value.type !== "active") return;
  try {
    await navigator.clipboard.writeText(invitationUrl(panel.value.id));
    showToast("リンクをコピーしました");
  } catch {
    showError("コピーできませんでした");
  }
}

async function revoke(id: InvitationId) {
  if (busy) return;
  busy = true;
  clearError();
  try {
    const result = await services.invitations.revoke(groupId, id);
    if (result.ok) {
      showToast("招待を取り消しました");
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError("招待を取り消せませんでした");
}

const removing = ref<{ uid: UserUid; nickname: string; count: number }>();
const confirmingRemove = ref(false);
const confirmingLeave = ref(false);

async function askRemove(uid: UserUid) {
  if (busy) return;
  busy = true;
  clearError();
  try {
    removing.value = {
      uid,
      nickname: members.value.find((m) => m.uid === uid)?.nickname ?? "",
      count: await services.groups.countActiveAssignments(groupId, uid),
    };
    confirmingRemove.value = true;
  } catch {
    showError("読み込めませんでした");
  } finally {
    busy = false;
  }
}

async function remove() {
  if (busy || !overview.value || !removing.value) return;
  busy = true;
  clearError();
  try {
    const result = await removeMember(
      services.groups,
      groupId,
      overview.value.roster,
      viewer.uid,
      removing.value.uid,
    );
    if (result.ok) {
      showToast(`${removing.value.nickname}を外しました`);
      return;
    }
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  showError("外せませんでした");
}

async function leave() {
  if (busy || !overview.value) return;
  busy = true;
  clearError();
  let left = false;
  try {
    left = (
      await leaveGroup(
        services.groups,
        groupId,
        overview.value.roster,
        viewer.uid,
      )
    ).ok;
  } catch {
    // 下で知らせる。
  } finally {
    busy = false;
  }
  if (!left) {
    showError("グループから抜けられませんでした");
    return;
  }
  // 抜けた後の端末の後始末は、失敗しても抜けたことは変わらないので、session が示す。
  await session.leftGroup();
  await router.replace({ name: "welcome" });
}
</script>

<template>
  <MembersScreen
    :roster="overview?.roster"
    :members="members"
    :viewer-uid="viewer.uid"
    :failed="failed"
    @back="router.push({ name: 'settings' })"
    @remove="askRemove"
    @leave="confirmingLeave = true"
    @reload="attempt++"
  >
    <InvitationPanel
      :panel="panel"
      :own-email="viewer.email"
      @create="create"
      @send-mail="sendMail"
      @copy-link="copyLink"
      @revoke="revoke"
    />
  </MembersScreen>
  <ConfirmDialog
    v-model:open="confirmingRemove"
    :title="`${removing?.nickname ?? ''}をグループから外しますか`"
    :message="`利用中のリストの${removing?.nickname ?? ''}の担当 ${String(removing?.count ?? 0)}件は、自分の担当になります`"
    confirm-label="外す"
    danger
    @confirm="remove"
  />
  <ConfirmDialog
    v-model:open="confirmingLeave"
    title="グループから抜けますか"
    confirm-label="抜ける"
    danger
    @confirm="leave"
  />
</template>
