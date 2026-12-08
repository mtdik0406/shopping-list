/**
 * 画面を開ける状態（ui.md 3.3 起動時の振り分け）。invited は招待のリンクで、ログインしていれば所属を問わない。
 * deleting は、管理者が始めたグループの削除が終わっていない状態。
 */
export type Access =
  | "signed-out"
  | "no-group"
  | "member"
  | "deleting"
  | "removed"
  | "failed"
  | "invited";

export type SessionState =
  | { readonly phase: "failed" }
  | { readonly phase: "ready"; readonly signedIn: false }
  | {
      readonly phase: "ready";
      readonly signedIn: true;
      readonly membership: "none" | "member" | "deleting" | "lost";
    };

export type HomeRoute =
  "login" | "welcome" | "lists" | "group-delete" | "removed" | "unavailable";

const HOME: Record<Exclude<Access, "invited">, HomeRoute> = {
  "signed-out": "login",
  "no-group": "welcome",
  member: "lists",
  deleting: "group-delete",
  removed: "removed",
  failed: "unavailable",
};

function accessOf(session: SessionState): Exclude<Access, "invited"> {
  if (session.phase === "failed") return "failed";
  if (!session.signedIn) return "signed-out";
  switch (session.membership) {
    case "member":
      return "member";
    case "deleting":
      return "deleting";
    case "lost":
      return "removed";
    case "none":
      return "no-group";
  }
}

/** 開こうとした画面を今の状態で開けなければ、その状態で開く画面を返す。required は、開ける状態の一覧でもよい。 */
export function redirectFor(
  required: Access | readonly Access[],
  session: SessionState,
): HomeRoute | undefined {
  const access = accessOf(session);
  const allowed: readonly Access[] =
    typeof required === "string" ? [required] : required;
  // 削除中のグループの管理者は、招待のリンクより先に削除の続きを消す（ui.md 3.3）。
  if (allowed.includes("invited"))
    return access === "failed" ||
      access === "signed-out" ||
      access === "deleting"
      ? HOME[access]
      : undefined;
  return allowed.includes(access) ? undefined : HOME[access];
}
