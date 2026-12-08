import { defineConfig } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";

// https://vite.dev/config/
export default defineConfig({
  base: "/",
  plugins: [
    {
      name: "vite-plugin-dev-cache-per-port",
      apply: "serve",
      config(config) {
        // Parallel dev/test servers must not replace each other's optimized deps.
        return {
          cacheDir: `node_modules/.vite/port-${config.server?.port ?? 5173}`,
        };
      },
    },
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  build: {
    outDir: "dist",
  },
});
