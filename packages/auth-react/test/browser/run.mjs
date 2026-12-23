/**
 * `pnpm test:browser`: finds a Chrome, says which, runs the scenarios in it and
 * says how many ran. No browser, a skipped scenario or none at all is a failure.
 */
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium } from "playwright-core";
import { startVitest } from "vitest/node";

const NAMES = ["google-chrome-stable", "google-chrome", "chrome", "chromium", "chromium-browser"];
const MAC = ["Google Chrome", "Chromium"].map((app) => `/Applications/${app}.app/Contents/MacOS/${app}`);

function fail(message) {
  console.error(`test:browser: FAILED, ${message}`);
  process.exit(1);
}

function runnable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function locate() {
  const named = process.env.STAPEL_CHROMIUM;
  // A named browser is the only one tried: falling back would test another.
  if (named) return runnable(named) ? named : fail(`STAPEL_CHROMIUM is no executable file: ${named}`);
  const onPath = (process.env.PATH ?? "").split(delimiter).flatMap((dir) => NAMES.map((name) => join(dir, name)));
  const found = [...onPath, ...MAC].find((path) => existsSync(path) && runnable(path));
  return found ?? fail("no Chrome or Chromium found. Install one, or name its binary in STAPEL_CHROMIUM.");
}

const executablePath = locate();
const version = await chromium
  .launch({ executablePath, args: ["--no-proxy-server"] })
  .then(async (browser) => {
    const found = browser.version();
    await browser.close();
    return found;
  })
  .catch((error) => fail(`${executablePath} does not start: ${error.message}`));
console.log(`test:browser: ${executablePath}, version ${version}`);

process.env.STAPEL_CHROMIUM = executablePath;
const vitest = await startVitest("test", [], { config: "vitest.browser.config.ts", run: true });
const states = vitest.state.getTestModules().flatMap((file) => [...file.children.allTests()].map((test) => test.result().state));
const broken = process.exitCode || vitest.state.getUnhandledErrors().length > 0;
await vitest.close();

const passed = states.filter((state) => state === "passed").length;
const failed = states.filter((state) => state === "failed").length;
const idle = states.length - passed - failed;
console.log(`test:browser: ${passed + failed} scenarios executed, ${passed} passed, ${failed} failed, ${idle} not run`);
if (states.length === 0) fail("no scenario ran");
if (failed > 0 || idle > 0 || broken) fail("see above");
process.exit(0);
