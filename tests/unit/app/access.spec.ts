import { describe, expect, it } from "vitest";
import {
  type Access,
  redirectFor,
  type SessionState,
} from "@/app/router/access";

const signedOut: SessionState = { phase: "ready", signedIn: false };
const noGroup: SessionState = {
  phase: "ready",
  signedIn: true,
  membership: "none",
};
const member: SessionState = {
  phase: "ready",
  signedIn: true,
  membership: "member",
};
const removed: SessionState = {
  phase: "ready",
  signedIn: true,
  membership: "lost",
};
const failed: SessionState = { phase: "failed" };

describe("起動時の振り分け（ui.md 3.3）", () => {
  it.each<[string, SessionState, Access]>([
    ["未ログイン → ログイン", signedOut, "signed-out"],
    ["未所属 → はじめに", noGroup, "no-group"],
    ["所属中 → リスト", member, "member"],
    ["除外を検知 → グループから外れました", removed, "removed"],
    ["読み込めない → 再読み込みの案内", failed, "failed"],
  ])("%s は、そのまま開く", (_label, session, access) => {
    expect(redirectFor(access, session)).toBeUndefined();
  });

  it.each<[string, Access, SessionState, string]>([
    ["未ログインでリストを開く", "member", signedOut, "login"],
    ["未ログインではじめにを開く", "no-group", signedOut, "login"],
    ["未所属でリストを開く", "member", noGroup, "welcome"],
    ["未所属でログインを開く", "signed-out", noGroup, "welcome"],
    ["所属中にはじめにを開く（2つ目のグループ）", "no-group", member, "lists"],
    ["所属中にログインを開く", "signed-out", member, "lists"],
    ["除外を検知した後にリストを開く", "member", removed, "removed"],
    ["除外を検知した後にはじめにを開く", "no-group", removed, "removed"],
    ["所属中にグループから外れましたを開く", "removed", member, "lists"],
    ["読み込めないときにリストを開く", "member", failed, "unavailable"],
    ["読み込めた後に再読み込みの案内を開く", "failed", member, "lists"],
  ])("%s と、開ける画面へ移す", (_label, access, session, home) => {
    expect(redirectFor(access, session)).toBe(home);
  });
});

describe("招待のリンク（ui.md 3.3）", () => {
  it.each([noGroup, member, removed])(
    "ログインしていれば、所属を問わず開く",
    (session) => {
      expect(redirectFor("invited", session)).toBeUndefined();
    },
  );

  it("未ログインならログインへ、読み込めなければ再読み込みの案内へ", () => {
    expect(redirectFor("invited", signedOut)).toBe("login");
    expect(redirectFor("invited", failed)).toBe("unavailable");
  });
});
