// 依存の向き（docs/development.md「リポジトリ推奨構成」、ADR 0008）を検査する。
// import 先をファイルに解決してから判定する。許可する参照先だけを並べ、それ以外は外部のパッケージを含めて拒否する。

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
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.app.json" },
  },
};
