import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { resolve } from "path";

export default defineConfig(({ mode }) => {
  // Also read the repo-root .env so VITE_* vars live in one place locally.
  const rootEnv = loadEnv(mode, resolve(__dirname, "../.."), "VITE_");
  for (const [k, v] of Object.entries(rootEnv)) {
    if (!process.env[k]) process.env[k] = v;
  }
  return {
    plugins: [react()],
    server: { port: 5173 },
    build: {
      rollupOptions: {
        output: {
          // Stable vendor chunks: the heavy libraries cache independently of
          // app code, and the landing route ships without the canvas stack.
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            konva: ["konva", "react-konva"],
            yjs: ["yjs", "y-indexeddb", "@hocuspocus/provider"],
            matter: ["matter-js"],
          },
        },
      },
    },
    resolve: {
      // Consume the shared package as TS source: its dist is CommonJS (for the
      // Nest/Node apps) and Rollup's CJS named-export detection trips on it.
      alias: {
        "@rcic/shared": resolve(
          __dirname,
          "../../packages/shared/src/index.ts",
        ),
      },
    },
  };
});
