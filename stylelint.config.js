const colorFunctions = [
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
];

// 余白のプロパティでは、単位付きの数値を直接書かない（0・auto・var(--space-*)・calc()・max()・env() などは書ける）。
const spacingProperties =
  "/^(margin|padding)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^(row-|column-)?gap$/";
const literalLength = String.raw`/(^|[\s(,*/])[-+]?(\d*\.)?\d+(px|rem|em|%|ch|ex|lh|rlh|vw|vh|vmin|vmax|[dls]v[hw]|cm|mm|q|in|pt|pc)(?![a-z])/i`;

/** @type {import('stylelint').Config} */
export default {
  extends: ["stylelint-config-standard", "stylelint-config-recommended-vue"],
  rules: {
    "color-no-hex": [
      true,
      {
        message: "色は tokens.css の CSS 変数を使う（直接の16進カラーは禁止）",
      },
    ],
    "color-named": [
      "never",
      { message: "色は tokens.css の CSS 変数を使う（名前付き色は禁止）" },
    ],
    "function-disallowed-list": [
      colorFunctions,
      { message: "色は tokens.css の CSS 変数を使う（色関数は禁止）" },
    ],
    "declaration-property-value-disallowed-list": [
      { [spacingProperties]: [literalLength] },
      {
        message: (property, value) =>
          `余白は tokens.css の --space-* を使う（${property}: ${value}）`,
      },
    ],
    "declaration-property-value-allowed-list": [
      {
        font: [String.raw`/^var\(--text-[a-z-]+\)$/`, "inherit"],
        "font-family": [String.raw`/^var\(--font-[a-z-]+\)$/`, "inherit"],
        "/^(font-size|line-height)$/": ["inherit"],
      },
      {
        message: (property, value) =>
          `書体は tokens.css の --text-*・--font-* を使う（${property}: ${value}）`,
      },
    ],
  },
  overrides: [
    {
      files: ["src/shared/styles/tokens.css"],
      rules: {
        "color-no-hex": null,
        "color-named": null,
        "function-disallowed-list": null,
        "color-hex-length": null,
        "alpha-value-notation": null,
        "color-function-notation": null,
        "color-function-alias-notation": null,
        "number-max-precision": null,
        "comment-empty-line-before": null,
        "value-keyword-case": null,
        "declaration-empty-line-before": null,
        "custom-property-empty-line-before": null,
      },
    },
  ],
};
