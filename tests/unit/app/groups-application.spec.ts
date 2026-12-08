import { describe, expect, it, vi } from "vitest";
import { createGroup } from "@/features/groups/application/create-group";
import {
  deletionProgressAfterFailure,
  groupDeletionStage,
  startGroupDeletion,
} from "@/features/groups/application/delete-group";
import type {
  GroupRepository,
  Membership,
} from "@/features/groups/application/group-repository";
import {
  leaveGroup,
  removeMember,
} from "@/features/groups/application/leave-or-remove";
import type { MemberDirectory } from "@/features/groups/application/member-directory";
import {
  clearLostMembership,
  groupDataOnDevice,
  holdsGroupData,
} from "@/features/groups/application/membership";
import { updateNickname } from "@/features/groups/application/update-nickname";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { ok } from "@/shared/utils/result";

const uid = "u1" as UserUid;
const groupId = "g1" as GroupId;

function repository(membership: Membership) {
  return {
    findMembership: vi.fn(() => Promise.resolve(membership)),
    confirmMembership: vi.fn(() => Promise.resolve(membership)),
    clearMembership: vi.fn(() => Promise.resolve()),
    create: vi.fn(() => Promise.resolve(ok(groupId))),
    countActiveAssignments: vi.fn(() => Promise.resolve(0)),
    removeMember: vi.fn(() => Promise.resolve()),
    countContents: vi.fn(() =>
      Promise.resolve({ lists: 0, staples: 0, stores: 0 }),
    ),
    startDeletion: vi.fn(() => Promise.resolve()),
    finishDeletion: vi.fn(() => Promise.resolve()),
  } satisfies GroupRepository;
}

describe("除外された後の所属の印", () => {
  it("［はじめに戻る］で印を消し、未所属にする（ADR 0010）", async () => {
    const groups = repository({ type: "lost" });
    expect(await clearLostMembership(groups, uid)).toEqual({ type: "none" });
    expect(groups.clearMembership).toHaveBeenCalledWith(uid);
  });
});

describe("グループの作成（FR-002）", () => {
  it("呼び名の前後の空白を除いて作成する", async () => {
    const groups = repository({ type: "none" });
    expect(await createGroup(groups, uid, " 花子 ")).toEqual(ok(groupId));
    expect(groups.create).toHaveBeenCalledWith(uid, "花子");
  });

  it("呼び名が空白だけなら作成しない", async () => {
    const groups = repository({ type: "none" });
    expect(await createGroup(groups, uid, "　 ")).toEqual({
      ok: false,
      error: { code: "name-empty" },
    });
    expect(groups.create).not.toHaveBeenCalled();
  });
});

const admin = "admin" as UserUid;
const partner = "partner" as UserUid;
const roster = { adminUid: admin, memberUids: [admin, partner] };

describe("脱退・除外（FR-007・010）", () => {
  it("一般メンバーは自分で脱退できる", async () => {
    const groups = repository({ type: "member", groupId });
    expect(await leaveGroup(groups, groupId, roster, partner)).toEqual(
      ok(undefined),
    );
    expect(groups.removeMember).toHaveBeenCalledWith(groupId, partner, partner);
  });

  it("管理者は脱退できない（FR-008）", async () => {
    const groups = repository({ type: "member", groupId });
    expect(await leaveGroup(groups, groupId, roster, admin)).toEqual({
      ok: false,
      error: { code: "not-allowed" },
    });
    expect(groups.removeMember).not.toHaveBeenCalled();
  });

  it("管理者は一般メンバーを除外できる", async () => {
    const groups = repository({ type: "member", groupId });
    expect(await removeMember(groups, groupId, roster, admin, partner)).toEqual(
      ok(undefined),
    );
    expect(groups.removeMember).toHaveBeenCalledWith(groupId, admin, partner);
  });

  it.each([
    ["一般メンバーが管理者を", partner, admin],
    ["管理者が自分を", admin, admin],
  ])("%s除外することはできない", async (_label, viewer, target) => {
    const groups = repository({ type: "member", groupId });
    expect(await removeMember(groups, groupId, roster, viewer, target)).toEqual(
      { ok: false, error: { code: "not-allowed" } },
    );
    expect(groups.removeMember).not.toHaveBeenCalled();
  });
});

describe("グループの削除（FR-008）", () => {
  it("管理者は削除を始められる", async () => {
    const groups = repository({ type: "member", groupId });
    expect(await startGroupDeletion(groups, groupId, roster, admin)).toEqual(
      ok(undefined),
    );
    expect(groups.startDeletion).toHaveBeenCalledWith(groupId);
  });

  it("一般メンバーは削除を始められない", async () => {
    const groups = repository({ type: "member", groupId });
    expect(await startGroupDeletion(groups, groupId, roster, partner)).toEqual({
      ok: false,
      error: { code: "not-allowed" },
    });
    expect(groups.startDeletion).not.toHaveBeenCalled();
  });
});

describe("呼び名の変更（FR-002・005）", () => {
  function directory() {
    return {
      observeMembers: vi.fn(() => () => undefined),
      observeMemberUids: vi.fn(() => () => undefined),
      observeGroup: vi.fn(() => () => undefined),
      updateNickname: vi.fn(() => Promise.resolve()),
    } satisfies MemberDirectory;
  }

  it("前後の空白を除いて保存する", async () => {
    const members = directory();
    expect(await updateNickname(members, groupId, uid, " 太郎 ")).toEqual(
      ok(undefined),
    );
    expect(members.updateNickname).toHaveBeenCalledWith(groupId, uid, "太郎");
  });

  it("空白だけなら保存しない", async () => {
    const members = directory();
    expect(await updateNickname(members, groupId, uid, "　")).toEqual({
      ok: false,
      error: { code: "name-empty" },
    });
    expect(members.updateNickname).not.toHaveBeenCalled();
  });
});

describe("グループの削除の進み具合（ADR 0021、ui.md 3.3）", () => {
  it("削除中なら確認せずに続きを消し、所属中なら確認から始める", () => {
    expect(groupDeletionStage({ type: "deleting", groupId })).toBe("continue");
    expect(groupDeletionStage({ type: "member", groupId })).toBe("confirm");
  });

  it.each<[Membership, string]>([
    [{ type: "none" }, "finished"],
    [{ type: "member", groupId }, "not-started"],
    [{ type: "deleting", groupId }, "unfinished"],
  ])("失敗の後に読み直した所属が %j なら %s", (membership, progress) => {
    expect(deletionProgressAfterFailure(membership)).toBe(progress);
  });
});

describe("所属がなくなったときの端末のグループの内容（FR-007、ui.md S-35）", () => {
  it.each<Membership>([{ type: "none" }, { type: "lost" }])(
    "グループの内容を持っていて、読み直した所属が %j なら消す",
    (membership) => {
      expect(groupDataOnDevice(membership, true, false)).toBe("clear");
    },
  );

  it("この起動で消せなかったなら、読み込み直さず消せないまま進める", () => {
    expect(groupDataOnDevice({ type: "lost" }, true, true)).toBe(
      "cannot-clear",
    );
  });

  it.each<[Membership, boolean]>([
    [{ type: "none" }, false],
    [{ type: "lost" }, false],
    [{ type: "member", groupId }, true],
    [{ type: "deleting", groupId }, true],
  ])("所属 %j・内容 %s なら残す", (membership, hadGroup) => {
    expect(groupDataOnDevice(membership, hadGroup, false)).toBe("keep");
  });

  it("所属中と削除中は、グループの内容を持ちうる", () => {
    expect(holdsGroupData({ type: "member", groupId })).toBe(true);
    expect(holdsGroupData({ type: "deleting", groupId })).toBe(true);
    expect(holdsGroupData({ type: "none" })).toBe(false);
  });
});
