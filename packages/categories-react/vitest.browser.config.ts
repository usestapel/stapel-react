import { defineConfig } from "vitest/config";

/** Scenarios in a real Chrome, started by `test/browser/run.mjs` (`pnpm test:browser`). */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/browser/**/*.test.ts"],
    allowOnly: false,
    // Above two page loads of `LOAD_TIMEOUT` (`harness.ts`), so that a load
    // that runs out is reported by the harness, with its reason.
    testTimeout: 300_000,
    hookTimeout: 300_000,
    // A loaded machine takes seconds over what an idle one does at once.
    expect: { poll: { timeout: 10_000 } },
  },
});
