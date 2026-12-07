// Google のログインから戻ると、ログインの画面から起動し直すので、開こうとした招待のリンクを覚えておく（ui.md 3.4 F2）。
const KEY = "shopping-list:join-after-sign-in";

export function rememberJoin(path: string): void {
  sessionStorage.setItem(KEY, path);
}

export function takeRememberedJoin(): string | null {
  const path = sessionStorage.getItem(KEY);
  if (path !== null) sessionStorage.removeItem(KEY);
  return path;
}
