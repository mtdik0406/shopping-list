import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// node の環境で動かす試験（@vitest-environment node）には document が無い。
if (typeof document !== "undefined") {
  // トーストの表示時間などを tokens.css から読むので、jsdom の文書に読み込む。
  const tokens = document.createElement("style");
  tokens.textContent = readFileSync(
    resolve("src/shared/styles/tokens.css"),
    "utf8",
  );
  document.head.append(tokens);

  // jsdom は showModal() を持たない。開閉の配線だけを単体で確かめ、ブラウザでの振る舞いは画面で確かめる。
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };

  // jsdom は配置を計算しないので、大きさの監視とスクロールは何もしない。スクロールは E2E で確かめる。
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => undefined;
}
