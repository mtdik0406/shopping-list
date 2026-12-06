// 依存の向き（docs/development.md「リポジトリ推奨構成」、ADR 0008・0020）を検査する。
// import 先をファイルに解決してから判定する。許可する参照先だけを並べる。domain の規則は外部のパッケージも拒否し、
// 層の規則はアプリ内のコード（src/）だけを判定する。外部のパッケージは firebase-sdk の規則で Firebase だけを拒否する。

/** domain を持つ機能と、表で参照してよいほかの機能。 */
const DOMAIN_REFERENCES = {
  auth: [],
  groups: [],
  invitations: ["groups"],
  stores: [],
  staples: ["stores"],
  "shopping-lists": ["stores", "groups"],
};

const SHARED_PURE = ["^src/shared/domain/", "^src/shared/utils/"];
const ANY_DOMAIN = "^src/features/[^/]+/domain/";
const SHARED_COMPONENTS = "^src/shared/components/";
const SHARED_FIREBASE = "^src/shared/firebase/";
const COMPOSITION_ROOT = ["^src/app/", "^src/main\\.ts$", "^src/App\\.vue$"];

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: "shared-utils",
      comment: "shared/utils から参照してよいのは shared/utils だけ。",
      severity: "error",
      from: { path: "^src/shared/utils/" },
      to: { pathNot: "^src/shared/utils/" },
    },
    {
      name: "shared-domain",
      comment:
        "shared/domain から参照してよいのは shared/domain と shared/utils だけ。",
      severity: "error",
      from: { path: "^src/shared/domain/" },
      to: { pathNot: SHARED_PURE },
    },
    {
      name: "shared-to-features",
      comment:
        "shared から features は参照しない（shared/domain と shared/utils は上の規則で検査する）。",
      severity: "error",
      from: { path: "^src/shared/", pathNot: SHARED_PURE },
      to: { path: "^src/features/" },
    },
    ...Object.entries(DOMAIN_REFERENCES).map(([feature, targets]) => ({
      name: `${feature}-domain`,
      comment: `features/${feature}/domain から参照してよいのは、同じ domain、${targets
        .map((t) => `features/${t}/domain、`)
        .join("")}shared/domain、shared/utils だけ。`,
      severity: "error",
      from: { path: `^src/features/${feature}/domain/` },
      to: {
        pathNot: [feature, ...targets]
          .map((f) => `^src/features/${f}/domain/`)
          .concat(SHARED_PURE),
      },
    })),
    {
      name: "features-components",
      comment:
        "components から参照してよいアプリ内のコードは、同じ機能の components、features/*/domain、shared/components・shared/domain・shared/utils だけ。",
      severity: "error",
      from: { path: "^src/features/([^/]+)/components/" },
      to: {
        path: "^src/",
        pathNot: [
          "^src/features/$1/components/",
          ANY_DOMAIN,
          SHARED_COMPONENTS,
          ...SHARED_PURE,
        ],
      },
    },
    {
      name: "features-application",
      comment:
        "application から参照してよいアプリ内のコードは、同じ機能の application、features/*/domain、shared/domain・shared/utils だけ。Repository は引数で受ける。",
      severity: "error",
      from: { path: "^src/features/([^/]+)/application/" },
      to: {
        path: "^src/",
        pathNot: ["^src/features/$1/application/", ANY_DOMAIN, ...SHARED_PURE],
      },
    },
    {
      name: "features-infrastructure",
      comment:
        "infrastructure から参照してよいアプリ内のコードは、同じ機能の infrastructure・application、features/*/domain、shared/firebase・shared/domain・shared/utils だけ。",
      severity: "error",
      from: { path: "^src/features/([^/]+)/infrastructure/" },
      to: {
        path: "^src/",
        pathNot: [
          "^src/features/$1/infrastructure/",
          "^src/features/$1/application/",
          ANY_DOMAIN,
          SHARED_FIREBASE,
          ...SHARED_PURE,
        ],
      },
    },
    {
      name: "firebase-sdk",
      comment:
        "Firebase の SDK を使うのは、features/*/infrastructure と shared/firebase だけ。",
      severity: "error",
      from: {
        path: "^src/",
        pathNot: ["^src/features/[^/]+/infrastructure/", SHARED_FIREBASE],
      },
      // 解決できない import（単体の試験の一時フォルダ）も対象にするため、パッケージ名の位置で判定する。
      to: { path: "(^|node_modules/)@?firebase(/|$)" },
    },
    {
      name: "shared-firebase",
      comment:
        "shared/firebase から参照してよいアプリ内のコードは、shared/firebase と shared/utils だけ。",
      severity: "error",
      from: { path: SHARED_FIREBASE },
      to: { path: "^src/", pathNot: [SHARED_FIREBASE, "^src/shared/utils/"] },
    },
    {
      name: "shared-components",
      comment:
        "shared/components から参照してよいアプリ内のコードは、shared/components、shared/domain、shared/utils だけ。",
      severity: "error",
      from: { path: SHARED_COMPONENTS },
      to: { path: "^src/", pathNot: [SHARED_COMPONENTS, ...SHARED_PURE] },
    },
    {
      name: "composition-root",
      comment:
        "src/app は画面と Repository を組み立てる場所で、ほかから参照しない（main.ts と App.vue を除く）。",
      severity: "error",
      from: { path: "^src/", pathNot: COMPOSITION_ROOT },
      to: { path: "^src/app/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.app.json" },
  },
};
