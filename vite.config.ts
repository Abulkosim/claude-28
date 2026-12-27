import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// base "./" so the built files work from any folder, a file server or an artifact.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: false },
  test: { include: ["src/**/*.test.ts", "cli/**/*.test.ts"], environment: "node", testTimeout: 30000 },
});
