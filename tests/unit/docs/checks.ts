export interface Doc {
  path: string;
  text: string;
}

interface Line {
  path: string;
  number: number;
  text: string;
}

// 期間や個数（「PoC-02、24時間」など）を ID の省略形とみなさない。
const ID_LIST =
  /(?<![A-Za-z0-9-])((?:NFR|FR|AC-N|AC|RISK|PoC|P\d{2}|S|T-INV)-?|ADR )(\d+)((?:\s*[〜・,，、/／]\s*(?:\1)?\d+(?!\d|-\d|\s*(?:[件人日時年月回文字種章節]|px|%)))*)/g;

const DEFINITIONS: [path: string, pattern: RegExp][] = [
  ["docs/requirements.md", /^\| ((?:FR|NFR|RISK)-\d+)\s*\|/],
  ["docs/acceptance.md", /^### (AC-\d+) /],
  ["docs/acceptance.md", /^\| (AC-N\d+)\s*\|/],
  ["docs/acceptance.md", /^\| (T-INV-\d+) /],
  ["docs/validation.md", /^## (PoC-\d+)：/],
  ["docs/validation.md", /^\| (P\d{2}-\d+)\s*\|/],
  ["docs/ui.md", /^\| (S-\d+)\s*\|/],
];

function linesOf(doc: Doc): Line[] {
  return doc.text
    .split("\n")
    .map((text, i) => ({ path: doc.path, number: i + 1, text }));
}

function isAdr(path: string): boolean {
  return path.startsWith("docs/adr/");
}

/** 範囲（〜）と区切りで省略した ID を、1件ずつに展開する。 */
export function expandIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(ID_LIST)) {
    const [, prefix = "", first = "", rest = ""] = match;
    const id = (n: number, width: number) =>
      prefix + String(n).padStart(width, "0");
    ids.push(prefix + first);
    let previous = Number(first);
    const numbers = rest
      .replaceAll(prefix, "")
      .matchAll(/([〜・,，、/／])\s*(\d+)/g);
    for (const [, separator, digits = ""] of numbers) {
      // 桁数が違う数字は、ID の続きではない。
      if (digits.length !== first.length) break;
      const current = Number(digits);
      if (separator === "〜") {
        if (current <= previous)
          ids.push(`${id(previous, first.length)}〜${digits}（範囲が逆）`);
        for (let n = previous + 1; n <= current; n++)
          ids.push(id(n, first.length));
      } else {
        ids.push(id(current, first.length));
      }
      previous = current;
    }
  }
  return ids;
}

/** 定義元から ID を集める。同じ ID が2回定義されていれば duplicates に入れる。 */
export function collectDefinitions(docs: Doc[]): {
  ids: Set<string>;
  duplicates: string[];
} {
  const ids = new Set<string>();
  const duplicates: string[] = [];
  const add = (id: string) => {
    if (ids.has(id)) duplicates.push(id);
    ids.add(id);
  };
  for (const doc of docs) {
    const adr = /^docs\/adr\/(\d{4})-/.exec(doc.path);
    if (adr?.[1]) add(`ADR ${adr[1]}`);
    for (const [path, pattern] of DEFINITIONS) {
      if (doc.path !== path) continue;
      for (const line of linesOf(doc)) {
        const id = pattern.exec(line.text)?.[1];
        if (id) add(id);
      }
    }
  }
  return { ids, duplicates };
}

export function findUndefinedIds(docs: Doc[], defined: Set<string>): string[] {
  return docs.flatMap(linesOf).flatMap((line) =>
    expandIds(line.text)
      .filter((id) => !defined.has(id))
      .map((id) => `${line.path}:${String(line.number)} ${id}`),
  );
}

/** 冒頭の版の行以外にある版番号を探す。ADR は当時の版番号を書いてよい（development.md）。 */
export function findVersionReferences(docs: Doc[]): string[] {
  return docs
    .filter((doc) => !isAdr(doc.path))
    .flatMap(linesOf)
    .filter(
      (line) =>
        !(line.number <= 5 && /^- 版[：:]\s*v\d+(?:\.\d+)+$/.test(line.text)) &&
        /(?<![A-Za-z0-9])v\d+(?:\.\d+)+/.test(line.text),
    )
    .map((line) => `${line.path}:${String(line.number)} ${line.text.trim()}`);
}

/** 見出しの次の行から、次の「## 」見出しの前までを返す。 */
export function section(doc: Doc, heading: RegExp): string {
  const lines = doc.text.split("\n");
  const start = lines.findIndex(
    (line) => line.startsWith("## ") && heading.test(line),
  );
  if (start < 0)
    throw new Error(`${doc.path} に見出し ${String(heading)} がない`);
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** 表の指定した列（0始まり）の本文を、見出しと区切りの行を除いて返す。 */
export function tableColumn(text: string, column: number): string[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((line) => line.split("|")[column + 1]?.trim() ?? "");
}

export function missingIds(
  defined: Set<string>,
  pattern: RegExp,
  cells: string[],
): string[] {
  const found = new Set(cells.flatMap(expandIds));
  return [...defined].filter((id) => pattern.test(id) && !found.has(id));
}

// 技術スタックの表での名前と npm のパッケージ名。未導入の候補は含めない。
const PACKAGES: [name: RegExp, packageName: string][] = [
  [/\bVue (\d+)/, "vue"],
  [/\bTypeScript\b/, "typescript"],
  [/\bVite\b/, "vite"],
  [/\bPinia\b/, "pinia"],
  [/\bVue Router\b/, "vue-router"],
  [/\bVitest\b/, "vitest"],
  [/\bVue Test Utils\b/, "@vue/test-utils"],
];

/** 技術スタックに書いた導入済みのライブラリが、package.json にあるかを調べる。 */
export function findPackageMismatches(
  stack: string,
  versions: Record<string, string>,
): string[] {
  return PACKAGES.flatMap(([name, packageName]) => {
    const match = name.exec(stack);
    if (!match) return [];
    const version = versions[packageName];
    if (version === undefined)
      return [`${match[0]}：package.json に ${packageName} がない`];
    const major = match[1];
    if (major !== undefined && version.split(".")[0] !== major) {
      return [`${match[0]}：package.json は ${packageName} ${version}`];
    }
    return [];
  });
}

// 工程を表す語（development.md「文書の書き方と改訂」）と、ADR でなくした語。ADR は経緯の記録なので対象にしない。
const BANNED_WORDS: [word: RegExp, reason: string][] = [
  [
    /後工程|実装[前時後開]|現時点|現段階|まだ実装していない|STEP\s?\d/,
    "工程を表す語",
  ],
  [/申請/, "参加の申請は ADR 0009 でなくした"],
];

/** ADR の外の文書と src/ から、書かない語を探す。tests/ と firestore.rules は対象にしない。 */
export function findBannedWords(docs: Doc[]): string[] {
  return docs
    .filter((doc) => !isAdr(doc.path))
    .flatMap(linesOf)
    .flatMap((line) =>
      BANNED_WORDS.filter(([word]) => word.test(line.text)).map(
        ([word, reason]) =>
          `${line.path}:${String(line.number)} ${String(word.exec(line.text)?.[0])}（${reason}）`,
      ),
    );
}
