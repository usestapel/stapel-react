/**
 * Writes `flat-baseline.json`: the boxes of every flat tile as `<git ref>`
 * draws them. `tileInset.test.ts` holds the working source to these, so run
 * this only when a flat tile is MEANT to move, against the ref that moved it:
 *
 *   node --experimental-strip-types test/browser/record-flat.mjs <git ref>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { BOXES, WIDTHS, measureFlat, open, servePage } from "./harness.ts";

const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));
const ref = process.argv[2];
if (!ref) throw new Error("name the git ref to record");
const git = (...args) => execFileSync("git", ["-C", PACKAGE, ...args], { maxBuffer: 1 << 28 });
const commit = git("rev-parse", `${ref}^{commit}`).toString().trim();

const checkout = `${PACKAGE}.flat-baseline`;
mkdirSync(checkout, { recursive: true });
execFileSync("tar", ["-x", "-C", checkout], { input: git("archive", commit, "src") });

const executablePath =
  process.env.STAPEL_CHROMIUM ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({ executablePath });
const server = await servePage(`${checkout}/src`);
const lines = [];
try {
  for (const box of BOXES)
    for (const width of WIDTHS) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await open(page, server, "flat", box);
      const sections = Object.entries(await measureFlat(page));
      lines.push(
        `${JSON.stringify(`${box} ${width}`)}: {\n` +
          sections.map(([name, value]) => `${JSON.stringify(name)}: ${JSON.stringify(value)}`).join(",\n") +
          "\n}"
      );
      await page.close();
    }
} finally {
  await browser.close();
  await server.close();
  rmSync(checkout, { recursive: true, force: true });
}
writeFileSync(
  fileURLToPath(new URL("./flat-baseline.json", import.meta.url)),
  `{\n"ref": ${JSON.stringify(commit)},\n${lines.join(",\n")}\n}\n`
);
console.log(`recorded ${commit}`);
