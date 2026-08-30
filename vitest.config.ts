import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
    },
    include: ["apps/**/*.test.ts", "packages/**/*.test.ts", "test-data/**/*.test.ts"],
    passWithNoTests: false,
    testTimeout: 15_000,
  },
});
