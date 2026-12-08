import type { BrowserContext, Page } from "@playwright/test";

/** Emulator への接続だけを断つ。ブラウザはオンラインと判定したまま（ADR 0016）。 */
export async function blockEmulator(context: BrowserContext) {
  await context.route(
    `http://${process.env.FIRESTORE_EMULATOR_HOST ?? ""}/**`,
    (route) => route.abort("internetdisconnected"),
  );
}

/** ブラウザをオフラインと判定させ、Emulator への接続も断つ。 */
export async function goOffline(context: BrowserContext) {
  await blockEmulator(context);
  await context.setOffline(true);
}

/** オンラインに戻す。goOffline のほか、この context のすべての route も外す。 */
export async function goOnline(context: BrowserContext) {
  await context.setOffline(false);
  await context.unrouteAll({ behavior: "ignoreErrors" });
}

/** 購読（Listen の stream）だけを断つ。REST のトランザクションは通る。 */
export async function blockListenStream(context: BrowserContext) {
  await context.route("**/Listen/channel**", (route) =>
    route.abort("internetdisconnected"),
  );
}

/** 書き込み（Write の stream）だけを断つ。REST のトランザクションは通る。 */
export async function blockWriteStream(context: BrowserContext) {
  await context.route("**/Write/channel**", (route) =>
    route.abort("internetdisconnected"),
  );
}

/**
 * トランザクションのコミット（REST）を、返す関数を呼ぶまで止める。
 * 返す関数は、止めたコミットを通し、その応答を待つ。
 */
export async function holdCommits(page: Page) {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.context().route("**/documents:commit**", async (route) => {
    await held;
    await route.continue();
  });
  return async () => {
    const committed = page.waitForResponse("**/documents:commit**");
    release?.();
    await committed;
  };
}
