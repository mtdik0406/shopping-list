import js from "@eslint/js";
import {
  defineConfigWithVueTs,
  vueTsConfigs,
} from "@vue/eslint-config-typescript";
import prettierConfig from "eslint-config-prettier";
import pluginVue from "eslint-plugin-vue";
import pluginVueA11y from "eslint-plugin-vuejs-accessibility";
import globals from "globals";

export default defineConfigWithVueTs(
  {
    name: "app/ignores",
    ignores: [
      "dist/**",
      "storybook-static/**",
      "coverage/**",
      "node_modules/**",
      "docs/**",
    ],
  },
  {
    name: "app/globals",
    languageOptions: { globals: { ...globals.browser } },
  },
  js.configs.recommended,
  pluginVue.configs["flat/recommended"],
  vueTsConfigs.strictTypeChecked,
  ...pluginVueA11y.configs["flat/recommended"],
  {
    name: "app/readability",
    rules: { "no-nested-ternary": "error" },
  },
  {
    name: "app/e2e",
    files: ["tests/e2e/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='waitForTimeout']",
          message: "時間で待たず、画面の状態を待つ（web-first assertion）。",
        },
      ],
    },
  },
  {
    name: "app/config-files",
    files: ["*.config.js", "*.config.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  prettierConfig,
);
