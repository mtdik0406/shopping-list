// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  collectDefinitions,
  type Doc,
  expandIds,
  findBannedWords,
  findPackageMismatches,
  findUndefinedIds,
  findVersionReferences,
  missingIds,
  section,
  tableColumn,
} from "./checks";

const root = new URL("../../../", import.meta.url);

function read(path: string): string {
  return readFileSync(new URL(path, root), "utf8");
}

const docs: Doc[] = [
  "README.md",
  ...readdirSync(fileURLToPath(new URL("docs/", root)), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((path) => path.endsWith(".md"))
    .map((path) => `docs/${path}`),
].map((path) => ({ path, text: read(path) }));

function doc(path: string): Doc {
  const found = docs.find((d) => d.path === path);
  if (!found) throw new Error(`${path} がない`);
  return found;
}

const sources: Doc[] = readdirSync(fileURLToPath(new URL("src/", root)), {
  recursive: true,
  encoding: "utf8",
})
  .filter((path) => /\.(?:ts|vue)$/.test(path))
  .map((path) => ({ path: `src/${path}`, text: read(`src/${path}`) }));

const { ids: defined, duplicates } = collectDefinitions(docs);

describe("文書の検査", () => {
  it.each([
    "FR-",
    "NFR-",
    "RISK-",
    "AC-0",
    "AC-N",
    "T-INV-",
    "PoC-",
    "P01-",
    "P02-",
    "S-",
    "ADR ",
  ])("%s の定義を読み取れる", (prefix) => {
    expect([...defined].some((id) => id.startsWith(prefix))).toBe(true);
  });

  it("ID を重複して定義していない", () => {
    expect(duplicates).toEqual([]);
  });

  it("参照している ID がすべて定義されている", () => {
    expect(findUndefinedIds(docs, defined)).toEqual([]);
  });

  it("工程を表す語と、なくした語を書いていない", () => {
    expect(findBannedWords([...docs, ...sources])).toEqual([]);
  });

  it("冒頭の版の行以外に版番号を書いていない", () => {
    expect(findVersionReferences(docs)).toEqual([]);
  });

  it("受け入れ条件の追跡表に、すべての FR・NFR と AC・AC-N がある", () => {
    const table = section(doc("docs/acceptance.md"), /トレーサビリティ/);
    expect(missingIds(defined, /^N?FR-/, tableColumn(table, 0))).toEqual([]);
    expect(missingIds(defined, /^AC-/, tableColumn(table, 1))).toEqual([]);
  });

  it("UI 設計の対応表に、すべての AC がある", () => {
    const table = section(doc("docs/ui.md"), /受け入れ条件との対応/);
    expect(missingIds(defined, /^AC-\d/, tableColumn(table, 0))).toEqual([]);
  });

  it("RISK 台帳が、要件の RISK と過不足なく一致し、定義済みの PoC を指す", () => {
    const table = section(doc("docs/validation.md"), /RISK台帳/);
    const risks = tableColumn(table, 0).map((n) => `RISK-${n}`);
    expect(risks).toEqual([...defined].filter((id) => id.startsWith("RISK-")));
    const pocs = tableColumn(table, 2).flatMap((cell) =>
      expandIds(`PoC-${cell}`),
    );
    expect(pocs.filter((id) => !defined.has(id))).toEqual([]);
  });

  it("技術スタックの導入済みのライブラリが package.json と一致する", () => {
    const manifest = JSON.parse(read("package.json")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const stack = section(doc("docs/architecture.md"), /技術スタック/);
    expect(
      findPackageMismatches(stack, {
        ...manifest.dependencies,
        ...manifest.devDependencies,
      }),
    ).toEqual([]);
  });
});

describe("文書の検査が誤りを見つける", () => {
  it.each([
    ["FR-011〜013/020", ["FR-011", "FR-012", "FR-013", "FR-020"]],
    ["AC-01〜AC-03", ["AC-01", "AC-02", "AC-03"]],
    ["AC-02〜03、06", ["AC-02", "AC-03", "AC-06"]],
    ["AC-N01/02", ["AC-N01", "AC-N02"]],
    ["P01-09・11", ["P01-09", "P01-11"]],
    ["P01-09・P01-11", ["P01-09", "P01-11"]],
    ["T-INV-01・02", ["T-INV-01", "T-INV-02"]],
    ["ADR 0005・0006", ["ADR 0005", "ADR 0006"]],
    ["FR-004〜006、AC-03", ["FR-004", "FR-005", "FR-006", "AC-03"]],
    ["AC-03-6", ["AC-03"]],
    ["PoC-02、24時間", ["PoC-02"]],
    ["RISK-02", ["RISK-02"]],
  ])("%s を展開する", (text, expected) => {
    expect(expandIds(text)).toEqual(expected);
  });

  it("範囲の途中にある未定義の ID と、逆向きの範囲を見つける", () => {
    const sample = [{ path: "docs/a.md", text: "FR-001〜003\nFR-003〜001" }];
    expect(findUndefinedIds(sample, new Set(["FR-001", "FR-003"]))).toEqual([
      "docs/a.md:1 FR-002",
      "docs/a.md:2 FR-003〜001（範囲が逆）",
    ]);
  });

  it("重複した定義を見つける", () => {
    const text = "| FR-001 | a |\n| FR-001 | b |";
    expect(
      collectDefinitions([{ path: "docs/requirements.md", text }]).duplicates,
    ).toEqual(["FR-001"]);
  });

  it("本文の版番号だけを見つけ、冒頭の版の行と ADR は対象にしない", () => {
    const text = "# 題名\n\n- 版：v1.0\n\nrequirements.md v2.3 を参照";
    expect(
      findVersionReferences([
        { path: "docs/a.md", text },
        { path: "docs/adr/0001-a.md", text },
      ]),
    ).toEqual(["docs/a.md:5 requirements.md v2.3 を参照"]);
  });

  it("書かない語を見つけ、ADR は対象にしない", () => {
    const text = "表は後工程で決める\n参加を申請する";
    expect(
      findBannedWords([
        { path: "docs/a.md", text },
        { path: "docs/adr/0001-a.md", text },
      ]),
    ).toEqual([
      "docs/a.md:1 後工程（工程を表す語）",
      "docs/a.md:2 申請（参加の申請は ADR 0009 でなくした）",
    ]);
  });

  it("対応表から漏れた ID を見つける", () => {
    const table = "| 要件 | AC |\n| --- | --- |\n| FR-001 | AC-01 |";
    expect(
      missingIds(new Set(["FR-001", "FR-002"]), /^FR-/, tableColumn(table, 0)),
    ).toEqual(["FR-002"]);
  });

  it("package.json にないライブラリと、違うメジャー版を見つける", () => {
    expect(findPackageMismatches("Vue 3、Pinia", { vue: "4.0.0" })).toEqual([
      "Vue 3：package.json は vue 4.0.0",
      "Pinia：package.json に pinia がない",
    ]);
  });
});
