import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["packages/**/src/**/*.test.ts", "apps/**/tests/**/*.test.ts"],
    testTimeout: 20000,
    pool: "forks",
  },
});
