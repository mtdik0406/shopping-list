import { describe, expect, it } from "vitest";
import {
  canLeaveGroup,
  isGroupAdmin,
  isGroupFull,
  removableMember,
} from "@/features/groups/domain/group-roster";
import { uid } from "./ids";

const admin = uid("admin");
const partner = uid("partner");
const other = uid("other");
const pair = { adminUid: admin, memberUids: [admin, partner] };
const alone = { adminUid: admin, memberUids: [admin] };

describe("管理者と一般メンバー（FR-007・008・010）", () => {
  it("管理者は adminUid で、所属中の人", () => {
    expect(isGroupAdmin(pair, admin)).toBe(true);
    expect(isGroupAdmin(pair, partner)).toBe(false);
    expect(
      isGroupAdmin({ adminUid: admin, memberUids: [partner] }, admin),
    ).toBe(false);
  });

  it("2人で上限（FR-003）", () => {
    expect(isGroupFull(pair)).toBe(true);
    expect(isGroupFull(alone)).toBe(false);
  });

  it("管理者だけが相手を外せる。管理者自身は外せない", () => {
    expect(removableMember(pair, admin)).toBe(partner);
    expect(removableMember(pair, partner)).toBeUndefined();
    expect(removableMember(alone, admin)).toBeUndefined();
  });

  it("一般メンバーだけが脱退できる", () => {
    expect(canLeaveGroup(pair, partner)).toBe(true);
    expect(canLeaveGroup(pair, admin)).toBe(false);
    expect(canLeaveGroup(pair, other)).toBe(false);
  });
});
