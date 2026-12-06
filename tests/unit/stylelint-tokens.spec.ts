// @vitest-environment node
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

const configFile = fileURLToPath(
  new URL("../../stylelint.config.js", import.meta.url),
);
const tokensFile = fileURLToPath(
  new URL("../../src/shared/styles/tokens.css", import.meta.url),
);

async function ruleIds(
  code: string,
  codeFilename = "src/example.css",
): Promise<string[]> {
  const result = await stylelint.lint({ code, codeFilename, configFile });
  return (result.results[0]?.warnings ?? []).map((w) => w.rule);
}

describe("stylelint の色の直接指定の禁止", () => {
  it.each([
    ["16進カラー", ".a { color: #18201c; }\n", "color-no-hex"],
    ["名前付き色", ".a { color: red; }\n", "color-named"],
    ["色関数", ".a { color: rgb(0 0 0); }\n", "function-disallowed-list"],
  ])("%s を拒否する", async (_label, code, rule) => {
    expect(await ruleIds(code)).toContain(rule);
  });

  it("tokens.css の CSS 変数を使う指定は許可する", async () => {
    expect(await ruleIds(".a {\n  color: var(--color-text);\n}\n")).toEqual([]);
  });

  it(".vue ファイルの style でも拒否する", async () => {
    const code =
      '<template><p class="a" /></template>\n<style scoped>\n.a { color: #fff; }\n</style>\n';
    expect(await ruleIds(code, "src/Example.vue")).toContain("color-no-hex");
  });

  it("tokens.css 自身は16進カラーを定義できる", async () => {
    const code = await readFile(tokensFile, "utf8");
    expect(await ruleIds(code, tokensFile)).toEqual([]);
  });
});

describe("stylelint の余白の直接指定の禁止", () => {
  it.each([
    ["margin: 8px", ".a {\n  margin: 8px;\n}\n"],
    ["padding の一部の値", ".a {\n  padding: 0 var(--space-4) 12px;\n}\n"],
    ["gap の rem", ".a {\n  gap: 0.5rem;\n}\n"],
    [
      "calc() の中の数値",
      ".a {\n  margin-top: calc(var(--space-2) + 2px);\n}\n",
    ],
    [
      "env() の代わりの値",
      ".a {\n  padding-bottom: env(safe-area-inset-bottom, 8px);\n}\n",
    ],
    ["負の数値", ".a {\n  margin-inline-start: -4px;\n}\n"],
    ["calc() の掛け算", ".a {\n  margin: calc(2*8px);\n}\n"],
    ["%", ".a {\n  padding: 5%;\n}\n"],
    ["calc() の中の %", ".a {\n  margin: calc(50% - var(--space-2));\n}\n"],
  ])("%s を拒否する", async (_label, code) => {
    expect(await ruleIds(code)).toContain(
      "declaration-property-value-disallowed-list",
    );
  });

  it.each([
    ["0", ".a {\n  margin: 0;\n}\n"],
    ["auto と 0", ".a {\n  margin: auto 0 0;\n}\n"],
    ["トークン", ".a {\n  padding: var(--space-2) var(--space-4);\n}\n"],
    ["calc() の負の値", ".a {\n  margin: calc(-1 * var(--space-2)) 0;\n}\n"],
    [
      "max() と env()",
      ".a {\n  padding-bottom: max(var(--space-2), env(safe-area-inset-bottom));\n}\n",
    ],
    ["余白ではないプロパティ", ".a {\n  max-width: 400px;\n}\n"],
  ])("%s を許可する", async (_label, code) => {
    expect(await ruleIds(code)).toEqual([]);
  });
});

describe("stylelint の書体の直接指定の禁止", () => {
  it.each([
    ["font の値", ".a {\n  font: 700 1rem/1.5 sans-serif;\n}\n"],
    ["font-family の値", '.a {\n  font-family: "Zen Maru Gothic";\n}\n'],
    ["font-size", ".a {\n  font-size: 14px;\n}\n"],
    ["line-height", ".a {\n  line-height: 1.5;\n}\n"],
  ])("%s を拒否する", async (_label, code) => {
    expect(await ruleIds(code)).toContain(
      "declaration-property-value-allowed-list",
    );
  });

  it.each([
    ["font のトークン", ".a {\n  font: var(--text-body);\n}\n"],
    ["font-family のトークン", ".a {\n  font-family: var(--font-round);\n}\n"],
    ["inherit", ".a {\n  font: inherit;\n}\n"],
  ])("%s を許可する", async (_label, code) => {
    expect(await ruleIds(code)).toEqual([]);
  });
});
