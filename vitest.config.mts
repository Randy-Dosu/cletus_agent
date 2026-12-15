import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./apps/web", import.meta.url)) } },
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
  test: {
    environment: "node",
    include: ["packages/**/src/**/*.test.ts", "apps/**/tests/**/*.test.ts"],
    testTimeout: 20000,
    pool: "forks",
  },
});
