import { describe, expect, it } from "vitest";
import { isGroupMember } from "@/features/groups/domain/member-uids";
import type { UserUid } from "@/features/groups/domain/user-uid";

const a = "a" as UserUid;
const b = "b" as UserUid;

describe("isGroupMember", () => {
  it("memberUids にいればメンバー", () => {
    expect(isGroupMember([a, b], a)).toBe(true);
  });

  it("memberUids にいなければ、メンバーではない", () => {
    expect(isGroupMember([b], a)).toBe(false);
    expect(isGroupMember([], a)).toBe(false);
  });
});
