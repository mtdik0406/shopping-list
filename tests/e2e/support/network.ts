import type { BrowserContext } from "@playwright/test";

/** Emulator への接続だけを断つ。ブラウザはオンラインと判定したまま（ADR 0016）。 */
export async function blockEmulator(context: BrowserContext) {
  await context.route(
    `http://${process.env.FIRESTORE_EMULATOR_HOST ?? ""}/**`,
    (route) => route.abort("internetdisconnected"),
  );
}
