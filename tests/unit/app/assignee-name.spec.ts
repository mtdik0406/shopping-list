import { describe, expect, it } from "vitest";
import { assigneeName } from "@/features/shopping-lists/components/assignee-name";

describe("assigneeName", () => {
  it("自分は「自分」、相手は呼び名、以前のメンバーは「以前のメンバー」と呼ぶ", () => {
    expect(assigneeName({ type: "self" })).toBe("自分");
    expect(assigneeName({ type: "partner", nickname: "花子" })).toBe("花子");
    expect(assigneeName({ type: "former" })).toBe("以前のメンバー");
  });
});
