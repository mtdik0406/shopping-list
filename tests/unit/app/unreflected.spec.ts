import { describe, expect, it } from "vitest";
import { recordUnreflected, useUnreflected } from "@/app/providers/unreflected";
import type { UserUid } from "@/features/groups/domain/user-uid";

describe("反映されていないチェックの記録", () => {
  it("確認したものだけを消し、ほかの利用者の記録は残す", () => {
    const a = "a" as UserUid;
    const b = "b" as UserUid;
    const check = (itemName: string) => ({
      listName: "L",
      itemName,
      reason: "closed" as const,
    });
    recordUnreflected(a, check("牛乳"));
    recordUnreflected(b, check("卵"));
    const mine = useUnreflected(a);
    const seen = mine.checks.value;
    recordUnreflected(a, check("パン"));

    mine.acknowledge(seen);
    expect(mine.checks.value.map((c) => c.itemName)).toEqual(["パン"]);
    expect(useUnreflected(b).checks.value.map((c) => c.itemName)).toEqual([
      "卵",
    ]);
  });
});
