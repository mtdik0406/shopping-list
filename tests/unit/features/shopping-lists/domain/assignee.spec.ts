import { describe, expect, it } from "vitest";
import { uid } from "../../../ids";
import {
  defaultAssignee,
  labelAssignee,
} from "@/features/shopping-lists/domain/assignee";

describe("T-INV-09 担当の初期値", () => {
  it("表示中の人にする", () => {
    expect(defaultAssignee({ type: "member", uid: uid("b") }, uid("a"))).toBe(
      "b",
    );
    expect(defaultAssignee({ type: "member", uid: uid("a") }, uid("a"))).toBe(
      "a",
    );
  });

  it("「すべて」を表示中なら操作者にする", () => {
    expect(defaultAssignee({ type: "all" }, uid("a"))).toBe("a");
  });
});

describe("T-INV-09 担当の表示", () => {
  const members = [
    { uid: uid("a"), nickname: "太郎" },
    { uid: uid("b"), nickname: "花子" },
  ];

  it("見る人によって、自分と相手の呼び名を出し分ける", () => {
    expect(labelAssignee(uid("a"), uid("a"), members)).toEqual({
      type: "self",
    });
    expect(labelAssignee(uid("b"), uid("a"), members)).toEqual({
      type: "partner",
      nickname: "花子",
    });
    expect(labelAssignee(uid("a"), uid("b"), members)).toEqual({
      type: "partner",
      nickname: "太郎",
    });
  });

  it("現在のメンバーにいない担当は、後から参加した人の呼び名にしない", () => {
    expect(labelAssignee(uid("former"), uid("a"), members)).toEqual({
      type: "former",
    });
  });
});
