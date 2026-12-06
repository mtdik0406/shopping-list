import { describe, expect, it, vi } from "vitest";
import { createGroup } from "@/features/groups/application/create-group";
import type {
  GroupRepository,
  Membership,
} from "@/features/groups/application/group-repository";
import { resolveMembership } from "@/features/groups/application/membership";
import type { GroupId } from "@/features/groups/domain/group-id";
import type { UserUid } from "@/features/groups/domain/user-uid";
import { ok } from "@/shared/utils/result";

const uid = "u1" as UserUid;
const groupId = "g1" as GroupId;

function repository(membership: Membership) {
  return {
    findMembership: vi.fn(() => Promise.resolve(membership)),
    clearMembership: vi.fn(() => Promise.resolve()),
    create: vi.fn(() => Promise.resolve(ok(groupId))),
  } satisfies GroupRepository;
}

describe("起動時の所属", () => {
  it("除外された後に残った所属の印を消し、未所属にする（ADR 0010）", async () => {
    const groups = repository({ type: "lost" });
    expect(await resolveMembership(groups, uid)).toEqual({ type: "none" });
    expect(groups.clearMembership).toHaveBeenCalledWith(uid);
  });

  it.each<Membership>([{ type: "none" }, { type: "member", groupId }])(
    "所属が分かれば、印を変えない（%j）",
    async (membership) => {
      const groups = repository(membership);
      expect(await resolveMembership(groups, uid)).toEqual(membership);
      expect(groups.clearMembership).not.toHaveBeenCalled();
    },
  );
});

describe("グループの作成（FR-002）", () => {
  it("呼び名の前後の空白を除いて作成する", async () => {
    const groups = repository({ type: "none" });
    expect(await createGroup(groups, uid, " 花子 ")).toEqual(ok(groupId));
    expect(groups.create).toHaveBeenCalledWith(uid, "花子");
  });

  it.each([
    ["空白だけ", "　 ", { code: "name-empty" }],
    ["21文字", "あ".repeat(21), { code: "name-too-long", length: 21, max: 20 }],
  ])("呼び名が%sなら作成しない", async (_label, input, error) => {
    const groups = repository({ type: "none" });
    expect(await createGroup(groups, uid, input)).toEqual({
      ok: false,
      error,
    });
    expect(groups.create).not.toHaveBeenCalled();
  });
});
