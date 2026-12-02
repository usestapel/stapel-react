/**
 * vitest runs without injected globals, so testing-library's automatic
 * afterEach cleanup never registers; unmount here for every file. The
 * `waitFor` budget is raised with the vitest budgets in `vitest.config.ts`
 * (a loaded CI runner is slower than testing-library's 1s default).
 */
import { afterEach } from "vitest";
import { cleanup, configure } from "@testing-library/react";

configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
});
