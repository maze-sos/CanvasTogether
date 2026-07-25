import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    // Nest resolves injected dependencies from the `design:paramtypes` metadata
    // tsc emits. Vitest's default esbuild transform drops decorator metadata,
    // so DI fails at runtime under test only — swc emits it.
    swc.vite({
      module: { type: "es6" },
      jsc: {
        target: "es2022",
        parser: { syntax: "typescript", decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    include: ["src/**/*.spec.ts", "test/**/*.spec.ts"],
    setupFiles: ["./test/setup-env.ts"],
    // The e2e suite talks to one shared Postgres/Redis; parallel files would
    // race each other's rate-limit counters and cleanup.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
