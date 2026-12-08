import { describe, expect, it, vi } from "vitest";
import { createInvitation } from "@/features/invitations/application/create-invitation";
import type { InvitationRepository } from "@/features/invitations/application/invitation-repository";
import { joinByInvitation } from "@/features/invitations/application/join-by-invitation";
import type { InvitationId } from "@/features/invitations/domain/invitation";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { ok } from "@/shared/utils/result";

const groupId = "g1" as GroupId;
const invitationId = "i1" as InvitationId;
const created = {
  id: invitationId,
  createdAt: new Date("2026-11-24T05:30:00Z"),
};
const admin = "admin" as UserUid;
const partner = "partner" as UserUid;
const alone = { adminUid: admin, memberUids: [admin] };
const viewer = { uid: admin, email: "Admin@example.com" };

function repository() {
  return {
    observe: vi.fn(() => () => undefined),
    create: vi.fn(() => Promise.resolve(ok(created))),
    revoke: vi.fn(() => Promise.resolve(ok(undefined))),
    eraseExpiredInvitee: vi.fn(() => Promise.resolve(ok(undefined))),
    readForInvitee: vi.fn(() =>
      Promise.resolve({ type: "unreadable" } as const),
    ),
    join: vi.fn(() => Promise.resolve(ok("joined" as const))),
  } satisfies InvitationRepository;
}

describe("招待の作成（FR-004・010）", () => {
  it("宛先の前後の空白を除き、小文字にそろえて作成する", async () => {
    const invitations = repository();
    expect(
      await createInvitation(
        invitations,
        groupId,
        alone,
        viewer,
        " B@Example.com ",
      ),
    ).toEqual(ok(created));
    expect(invitations.create).toHaveBeenCalledWith(groupId, "b@example.com");
  });

  it.each([
    ["空", " ", { code: "email-empty" }],
    ["メールアドレスの形でない", "b.example.com", { code: "email-invalid" }],
    ["管理者自身", " admin@EXAMPLE.com", { code: "email-own" }],
  ])("宛先が%sなら作成しない", async (_label, input, error) => {
    const invitations = repository();
    expect(
      await createInvitation(invitations, groupId, alone, viewer, input),
    ).toEqual({ ok: false, error });
    expect(invitations.create).not.toHaveBeenCalled();
  });

  it("グループが2人の間は作成しない", async () => {
    const invitations = repository();
    expect(
      await createInvitation(
        invitations,
        groupId,
        { adminUid: admin, memberUids: [admin, partner] },
        viewer,
        "c@example.com",
      ),
    ).toEqual({ ok: false, error: { code: "group-full" } });
    expect(invitations.create).not.toHaveBeenCalled();
  });

  it("管理者でなければ作成しない", async () => {
    const invitations = repository();
    expect(
      await createInvitation(
        invitations,
        groupId,
        { adminUid: partner, memberUids: [partner] },
        viewer,
        "c@example.com",
      ),
    ).toEqual({ ok: false, error: { code: "not-admin" } });
    expect(invitations.create).not.toHaveBeenCalled();
  });
});

describe("招待による参加（FR-005）", () => {
  it("呼び名の前後の空白を除いて参加する", async () => {
    const invitations = repository();
    expect(
      await joinByInvitation(
        invitations,
        partner,
        groupId,
        invitationId,
        " 花子 ",
      ),
    ).toEqual(ok("joined"));
    expect(invitations.join).toHaveBeenCalledWith(
      partner,
      groupId,
      invitationId,
      "花子",
    );
  });

  it("呼び名が21文字なら参加しない", async () => {
    const invitations = repository();
    expect(
      await joinByInvitation(
        invitations,
        partner,
        groupId,
        invitationId,
        "あ".repeat(21),
      ),
    ).toEqual({
      ok: false,
      error: { code: "name-too-long", length: 21, max: 20 },
    });
    expect(invitations.join).not.toHaveBeenCalled();
  });
});
