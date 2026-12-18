import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      exclude: ["**/*.test.ts", "dist/**"],
      thresholds: {
        statements: 80,
      },
    },
  },
});
