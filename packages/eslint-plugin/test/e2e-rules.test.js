import { describe } from "vitest";
import locator from "../rules/e2e-locator-by-id.js";
import fixedWait from "../rules/no-fixed-wait.js";
import { tsxTester } from "./helpers.js";

const E2E = "/app/e2e/appeals.spec.ts";

describe("e2e-locator-by-id", () => {
  tsxTester().run("stapel/e2e-locator-by-id", locator, {
    valid: [
      // By id: the seam's tid or act().
      { code: `await page.getByTestId(tid(opened, id)).click();`, filename: E2E },
      { code: `await act(page, opened, { key: id });`, filename: E2E },
      // Asserting on copy is allowed.
      { code: `await expect(page.getByText("Saved")).toBeVisible();`, filename: E2E },
      { code: `const t = page.getByRole("heading"); await expect(t).toHaveText("Inbox");`, filename: E2E },
      // A dynamic locator argument is not a literal selector.
      { code: `await page.locator(sel).click();`, filename: E2E },
      // Outside the e2e scope.
      { code: `await page.getByText("Save").click();`, filename: "/app/src/x.test.ts" },
    ],
    invalid: [
      { code: `await page.getByText("Save").click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.getByRole("button", { name: "Save" }).first().click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.locator(".ant-btn-primary").click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.getByLabel("Email").fill("a@b.c");`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `const btn = page.getByRole("button"); await btn.click();`, filename: E2E, errors: [{ messageId: "byCopy" }] },
      { code: `await page.getByText("Save").click();`, filename: "/app/tests/login.e2e.ts", errors: [{ messageId: "byCopy" }] },
    ],
  });
});

describe("no-fixed-wait", () => {
  tsxTester().run("stapel/no-fixed-wait", fixedWait, {
    valid: [
      { code: `await expect(page.getByTestId(id)).toBeVisible();`, filename: E2E },
      { code: `await page.waitForResponse((r) => r.url().includes("/api"));`, filename: E2E },
      { code: `await new Promise((r) => queue.push(r));`, filename: E2E },
      { code: `await page.waitForTimeout(500);`, filename: "/app/src/x.ts" },
    ],
    invalid: [
      { code: `await page.waitForTimeout(500);`, filename: E2E, errors: [{ messageId: "fixed" }] },
      { code: `await new Promise((r) => setTimeout(r, 300));`, filename: E2E, errors: [{ messageId: "fixed" }] },
      { code: `await new Promise((resolve) => { setTimeout(() => resolve(), 300); });`, filename: E2E, errors: [{ messageId: "fixed" }] },
      { code: `await sleep(1000);`, filename: E2E, errors: [{ messageId: "fixed" }] },
    ],
  });
});
