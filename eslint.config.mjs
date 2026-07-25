import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "**/*.d.ts",
      "apps/web/ct_dark_icons/**",
      "apps/web/ct_light_icons/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      // Prettier owns style; keep ESLint on correctness only.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      // Deliberately NOT enabling consistent-type-imports: the API compiles with
      // emitDecoratorMetadata, where rewriting a class import to `import type`
      // erases the runtime reference that NestJS DI and ValidationPipe read out
      // of `design:paramtypes`. The autofix silently breaks injection.
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    // Only the two classic rules: the v7 "recommended" set adds compiler-style
    // rules (refs-in-render etc.) that conflict with deliberate perf patterns
    // in CanvasStage (render-phase `latest` ref, stable handler identities).
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["**/*.test.ts", "**/scripts/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
