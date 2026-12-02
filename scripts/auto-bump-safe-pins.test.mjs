// The PyPI gate of the auto-bump bot: a wire-identical tag is bumped only once
// its version is on the index. No network here — the index answer is injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { distributionName, onlyPublished, pypiHasVersion } from "./auto-bump-safe-pins.mjs";

const PYPROJECT = `[build-system]\nrequires = ["hatchling"]\nname = "not-this"\n\n[project]\nname = "stapel-example"\nversion = "0.4.0"\n\n[tool.x]\nname = "nor-this"\n`;

const bump = (module, newest) => ({ module, oldRef: "a".repeat(40), newRef: "b".repeat(40), pinned: [0, 3, 0], newest });

test("distributionName reads [project] name and nothing else", () => {
  assert.equal(distributionName(PYPROJECT), "stapel-example");
  assert.equal(distributionName(`[tool.x]\nname = "x"\n`), null);
  assert.equal(distributionName(`[project]\nversion = "1"\n`), null);
});

test("only a version the index answers 200 for is bumped; 404 and unverifiable are skipped with the reason", async () => {
  const answers = { "0.4.0": true, "0.5.0": false, "0.6.0": null };
  const logs = [];
  const kept = await onlyPublished(
    [bump("a", [0, 4, 0]), bump("b", [0, 5, 0]), bump("c", [0, 6, 0])],
    () => PYPROJECT,
    async (_name, version) => answers[version],
    (line) => logs.push(line)
  );
  assert.deepEqual(kept.map((k) => k.module), ["a"]);
  assert.match(logs.join("\n"), /b: skipped — stapel-example 0\.5\.0 is not on PyPI yet/);
  assert.match(logs.join("\n"), /c: skipped — stapel-example 0\.6\.0 is unverifiable/);
});

test("an unreadable pyproject skips the bump instead of guessing a name", async () => {
  const logs = [];
  const kept = await onlyPublished([bump("a", [0, 4, 0])], () => { throw new Error("no file"); }, async () => true, (l) => logs.push(l));
  assert.deepEqual(kept, []);
  assert.match(logs[0], /no \[project\] name/);
});

test("pypiHasVersion maps the index's answers and never throws", async () => {
  const urls = [];
  const fake = (status) => async (url) => {
    urls.push(url);
    return { status };
  };
  assert.equal(await pypiHasVersion("stapel-example", "0.4.0", fake(200)), true);
  assert.equal(await pypiHasVersion("stapel-example", "0.4.0", fake(404)), false);
  assert.equal(await pypiHasVersion("stapel-example", "0.4.0", fake(503)), null);
  assert.equal(await pypiHasVersion("stapel-example", "0.4.0", async () => { throw new Error("offline"); }), null);
  assert.equal(urls[0], "https://pypi.org/pypi/stapel-example/0.4.0/json");
});
