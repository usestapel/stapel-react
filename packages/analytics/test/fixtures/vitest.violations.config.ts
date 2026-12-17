import { defineConfig } from "vitest/config";

// Runs the violations fixture suite on its own (spawned by testingHelpers.test.ts).
export default defineConfig({
  test: {
    root: new URL("../..", import.meta.url).pathname,
    environment: "jsdom",
    include: ["test/fixtures/violations.suite.tsx"],
  },
});
