import { describe, expect, it } from "vitest";
import {
  defaultAssignee,
  labelAssignee,
} from "@/features/shopping-lists/domain/assignee";

describe("T-INV-09 担当の初期値", () => {
  it("表示中の人にする", () => {
    expect(defaultAssignee({ type: "member", uid: "b" }, "a")).toBe("b");
    expect(defaultAssignee({ type: "member", uid: "a" }, "a")).toBe("a");
  });

  it("「すべて」を表示中なら操作者にする", () => {
    expect(defaultAssignee({ type: "all" }, "a")).toBe("a");
  });
});

describe("T-INV-09 担当の表示", () => {
  const members = [
    { uid: "a", nickname: "太郎" },
    { uid: "b", nickname: "花子" },
  ];

  it("見る人によって、自分と相手の呼び名を出し分ける", () => {
    expect(labelAssignee("a", "a", members)).toEqual({ type: "self" });
    expect(labelAssignee("b", "a", members)).toEqual({
      type: "partner",
      nickname: "花子",
    });
    expect(labelAssignee("a", "b", members)).toEqual({
      type: "partner",
      nickname: "太郎",
    });
  });

  it("現在のメンバーにいない担当は、後から参加した人の呼び名にしない", () => {
    expect(labelAssignee("former", "a", members)).toEqual({ type: "former" });
  });
});
