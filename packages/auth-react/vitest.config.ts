import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { TestProjectInlineConfiguration } from "vitest/config";

/** What a person does on the code step and around it: the files that render the skin's fields. */
const SCREENS = [
  "test/antdRange.test.ts",
  "test/composition.test.tsx",
  "test/defaultSkin.test.tsx",
  "test/otpEntry.test.tsx",
  "test/phoneEntry.test.tsx",
  "test/phoneReview.test.tsx",
  "test/securitySettings.test.tsx",
  "test/security/**/*.test.tsx",
];

/**
 * Those screens again on another antd: the ends of the declared peer range. The
 * path is absolute because the workspace packages import antd too.
 */
const onAntd = (name: string): TestProjectInlineConfiguration => {
  const replacement = fileURLToPath(new URL(`./node_modules/${name}/lib/index.js`, import.meta.url));
  return {
    extends: true,
    resolve: { alias: [{ find: /^antd$/, replacement }] },
    test: { name, include: SCREENS },
  };
};

export default defineConfig({
  test: {
    environment: "jsdom",
    // Full-CI runs the whole monorepo's suites in parallel (turbo); default
    // 5s per-test / 1s waitFor budgets flake under that load. Generous, not
    // permissive: green tests still resolve as fast as the awaited state.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    setupFiles: ["./test/vitest.setup.ts"],
    // auth-react is the largest jsdom suite; running its files across many
    // parallel forks WHILE turbo runs every other package's suite at once
    // pushed a jsdom worker to SIGSEGV (exit 139) on the release runner —
    // all tests PASS, a worker just crashes on teardown, failing the publish.
    // One forked process for this package: stable, fewer forks under the
    // aggregate load, only marginally slower (tests already pass in seconds).
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    projects: [
      { extends: true, test: { name: "antd", include: ["test/**/*.test.{ts,tsx}"], exclude: ["test/browser/**"] } },
      onAntd("antd-floor"),
      onAntd("antd-latest"),
      {
        // In Chrome, on the same two: what jsdom cannot show.
        test: {
          name: "chrome",
          environment: "node",
          include: ["test/browser/**/*.test.ts"],
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
