import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** トーストの表示時間などを tokens.css から読むので、jsdom の文書に読み込む。 */
export function loadTokens(): void {
  const style = document.createElement("style");
  style.textContent = readFileSync(
    resolve("src/shared/styles/tokens.css"),
    "utf8",
  );
  document.head.append(style);
}
