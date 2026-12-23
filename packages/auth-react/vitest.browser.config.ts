import { defineConfig } from "vitest/config";

/** Scenarios in a real Chrome, started by `test/browser/run.mjs` (`pnpm test:browser`). */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/browser/**/*.test.ts"],
    allowOnly: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
