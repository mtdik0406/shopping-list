import { describe, expect, it } from "vitest";
import type { GroupId } from "@/features/groups/domain/group-id";
import {
  type Invitation,
  type InvitationId,
  type InviteeEmail,
  invitationExpiresAt,
  invitationPanel,
  isInvitationPending,
  isInvitationUnexpired,
  joinScreen,
  joinStart,
  parseInviteeEmail,
} from "@/features/invitations/domain/invitation";
import { ok } from "@/shared/utils/result";
import { uid } from "../../../ids";

const created = new Date("2026-11-23T05:30:00Z");
const expires = new Date("2026-11-24T05:30:00Z");
const justBefore = new Date(expires.getTime() - 1);

describe("宛先（FR-004）", () => {
  it("前後の空白を除き、小文字にそろえる", () => {
    expect(parseInviteeEmail("  Hanako@Example.COM　", null)).toEqual(
      ok("hanako@example.com"),
    );
  });

  it.each([
    ["空", " 　", "email-empty"],
    ["@ がない", "hanako.example.com", "email-invalid"],
    ["@ が2つ", "a@b@example.com", "email-invalid"],
    ["途中に空白", "hana ko@example.com", "email-invalid"],
    [
      "管理者自身（大文字・小文字を区別しない）",
      " ME@example.com",
      "email-own",
    ],
  ])("%s は宛先にできない", (_label, input, code) => {
    expect(parseInviteeEmail(input, "me@Example.com")).toMatchObject({
      ok: false,
      error: { code },
    });
  });

  it("254文字までは宛先にでき、255文字はできない", () => {
    const at254 = `${"a".repeat(254 - "@example.com".length)}@example.com`;
    expect(parseInviteeEmail(at254, null).ok).toBe(true);
    expect(parseInviteeEmail(`a${at254}`, null)).toEqual({
      ok: false,
      error: { code: "email-too-long", max: 254 },
    });
  });
});

describe("期限（FR-004）", () => {
  it("作成から24時間。ちょうど24時間で期限切れ", () => {
    expect(invitationExpiresAt(created)).toEqual(expires);
    expect(isInvitationUnexpired(created, justBefore)).toBe(true);
    expect(isInvitationUnexpired(created, expires)).toBe(false);
  });
});

describe("有効な招待（FR-004・FR-006）", () => {
  const pending = {
    status: "active",
    inviteeEmail: "b@example.com" as InviteeEmail,
    createdAt: created,
  } as const;

  it("宛先があり、active で、期限内なら有効", () => {
    expect(isInvitationPending(pending, justBefore)).toBe(true);
  });

  it("期限が切れたら有効でない", () => {
    expect(isInvitationPending(pending, expires)).toBe(false);
  });

  it("宛先がなければ有効でない", () => {
    expect(
      isInvitationPending({ ...pending, inviteeEmail: null }, justBefore),
    ).toBe(false);
  });

  it.each(["revoked", "consumed"] as const)("%s なら有効でない", (status) => {
    expect(isInvitationPending({ ...pending, status }, justBefore)).toBe(false);
  });
});

describe("S-31 の招待の欄", () => {
  const id = "i1" as InvitationId;
  const email = "b@example.com" as InviteeEmail;
  const alone = { adminUid: uid("a"), memberUids: [uid("a")] };
  const pair = { adminUid: uid("a"), memberUids: [uid("a"), uid("b")] };
  const active: Invitation = {
    id,
    status: "active",
    inviteeEmail: email,
    createdAt: created,
  };

  it("期限内の有効な招待は、宛先と期限を示す", () => {
    expect(invitationPanel(alone, active, justBefore)).toEqual({
      type: "active",
      id,
      inviteeEmail: email,
      expiresAt: expires,
    });
  });

  it("期限が切れた招待は示さず、宛先を消して作成できるようにする（FR-006）", () => {
    expect(invitationPanel(alone, active, expires)).toEqual({
      type: "can-invite",
      eraseExpired: id,
    });
  });

  it.each([
    ["招待がない", null],
    ["使用済み", { ...active, status: "consumed", inviteeEmail: null }],
    ["取消済み", { ...active, status: "revoked", inviteeEmail: null }],
    ["期限切れで宛先を消した後", { ...active, inviteeEmail: null }],
  ] as const)("%s なら作成できる", (_label, invitation) => {
    expect(invitationPanel(alone, invitation, justBefore)).toEqual({
      type: "can-invite",
      eraseExpired: null,
    });
  });

  it("宛先の消去をサーバーが拒否した招待は、端末の時刻で期限が過ぎていても有効として示す", () => {
    expect(invitationPanel(alone, active, expires, true)).toEqual({
      type: "active",
      id,
      inviteeEmail: email,
      expiresAt: expires,
    });
  });

  it("グループが2人の間は出さない", () => {
    expect(invitationPanel(pair, null, justBefore)).toEqual({
      type: "hidden",
    });
  });
});

describe("招待のリンクを開いたとき（FR-005、ui.md 3.3・S-04）", () => {
  const g1 = "g1" as GroupId;
  const g2 = "g2" as GroupId;

  it.each([
    [
      "招待のグループに所属している",
      { type: "member", groupId: g1 },
      "open-group",
    ],
    [
      "ほかのグループに所属している",
      { type: "member", groupId: g2 },
      "other-group",
    ],
    [
      "削除を始めたほかのグループの印が残っている",
      { type: "deleting", groupId: g2 },
      "other-group",
    ],
    ["除外された後の印が残っている", { type: "lost" }, "clear-lost"],
    ["所属していない", { type: "none" }, "read-invitation"],
  ] as const)("%s", (_label, membership, expected) => {
    expect(joinStart(membership, g1)).toBe(expected);
  });

  it("期限内の招待なら参加でき、期限を示す", () => {
    expect(
      joinScreen(
        { type: "readable", status: "active", createdAt: created },
        justBefore,
      ),
    ).toEqual({ type: "joinable", expiresAt: expires });
  });

  it("期限切れなら、そのことを示す", () => {
    expect(
      joinScreen(
        { type: "readable", status: "active", createdAt: created },
        expires,
      ),
    ).toEqual({ type: "unavailable", reason: "expired" });
  });

  it("読めない招待（宛先と一致しない・使用済み・取消済み）は、理由を区別しない", () => {
    expect(joinScreen({ type: "unreadable" }, justBefore)).toEqual({
      type: "unavailable",
      reason: "unreadable",
    });
  });
});
