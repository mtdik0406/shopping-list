/** 画面を開ける状態（ui.md 3.3 起動時の振り分け）。 */
export type Access =
  "signed-out" | "no-group" | "member" | "removed" | "failed";

export type SessionState =
  | { readonly phase: "failed" }
  | { readonly phase: "ready"; readonly signedIn: false }
  | {
      readonly phase: "ready";
      readonly signedIn: true;
      readonly membership: "none" | "member" | "lost";
    };

export type HomeRoute =
  "login" | "welcome" | "lists" | "removed" | "unavailable";

const HOME: Record<Access, HomeRoute> = {
  "signed-out": "login",
  "no-group": "welcome",
  member: "lists",
  removed: "removed",
  failed: "unavailable",
};

function accessOf(session: SessionState): Access {
  if (session.phase === "failed") return "failed";
  if (!session.signedIn) return "signed-out";
  switch (session.membership) {
    case "member":
      return "member";
    case "lost":
      return "removed";
    case "none":
      return "no-group";
  }
}

/** 開こうとした画面を今の状態で開けなければ、その状態で開く画面を返す。 */
export function redirectFor(
  required: Access,
  session: SessionState,
): HomeRoute | undefined {
  const access = accessOf(session);
  return access === required ? undefined : HOME[access];
}
