// The peer-floor gate across the three trees a release passes through: the
// pull request that raises a floor together with the peer's changeset, main
// after it merged (changesets still pending), and the release train's version
// commit (changesets consumed, workspace version bumped, tag not cut yet).
// Each case runs the real script, copied into a scratch git repo with its own
// tags and branches; node_modules is linked from this checkout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");

function write(root, rel, body) {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body, null, 2) + "\n");
}

function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function corePkg(version) {
  return { name: "@stapel/core", version };
}

function analyticsPkg(version, floor) {
  return { name: "@stapel/analytics", version, peerDependencies: { "@stapel/core": `>=${floor} <1.0.0` } };
}

/** main with core 0.35.0 and analytics 0.3.0, both tagged. */
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "peer-floors-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of ["check-peer-floors.mjs", "packages-lib.mjs"]) {
    mkdirSync(join(root, "scripts"), { recursive: true });
    copyFileSync(join(HERE, f), join(root, "scripts", f));
  }
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
  write(root, ".gitignore", "node_modules\n");
  write(root, "package.json", { name: "fixture-root", private: true });
  write(root, "pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n');
  write(root, ".changeset/config.json", {
    baseBranch: "main",
    updateInternalDependencies: "patch",
    ___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH: { onlyUpdatePeerDependentsWhenOutOfRange: true },
  });
  write(root, "packages/core/package.json", corePkg("0.35.0"));
  write(root, "packages/core/src/index.ts", "export const Old = 1;\n");
  write(root, "packages/analytics/package.json", analyticsPkg("0.3.0", "0.35.0"));
  write(root, "packages/analytics/src/index.ts", 'import { Old } from "@stapel/core";\nexport const a = Old;\n');
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "test");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "add", "--", ".");
  git(root, "commit", "-q", "-m", "initial");
  git(root, "tag", "@stapel/core@0.35.0");
  git(root, "tag", "@stapel/analytics@0.3.0");
  return root;
}

/** The pull request: core exports `New`, analytics imports it at floor `floor`, changesets for both. */
function raiseFloor(root, { floor = "0.36.0", coreChangeset = true } = {}) {
  git(root, "checkout", "-q", "-b", "feature");
  write(root, "packages/core/src/index.ts", "export const Old = 1;\nexport const New = 2;\n");
  write(root, "packages/analytics/src/index.ts", 'import { Old, New } from "@stapel/core";\nexport const a = Old + New;\n');
  write(root, "packages/analytics/package.json", analyticsPkg("0.3.0", floor));
  if (coreChangeset) write(root, ".changeset/core-new.md", '---\n"@stapel/core": minor\n---\n\nNew.\n');
  write(root, ".changeset/analytics-new.md", '---\n"@stapel/analytics": minor\n---\n\nUses New.\n');
  git(root, "add", "--", ".");
  git(root, "commit", "-q", "-m", "raise the floor");
}

/** Merge the pull request: local main == HEAD, the changesets still on disk. */
function merge(root) {
  git(root, "checkout", "-q", "main");
  git(root, "merge", "-q", "--no-ff", "-m", "merge", "feature");
}

/** The version commit: changesets consumed, workspace versions bumped, no new tags. */
function versionCommit(root, { floor = "0.36.0" } = {}) {
  rmSync(join(root, ".changeset/core-new.md"), { force: true });
  rmSync(join(root, ".changeset/analytics-new.md"), { force: true });
  write(root, "packages/core/package.json", corePkg("0.36.0"));
  write(root, "packages/analytics/package.json", analyticsPkg("0.4.0", floor));
  git(root, "add", "-A", "--", ".");
  git(root, "commit", "-q", "-m", "chore: version packages");
}

function run(root) {
  const r = spawnSync(process.execPath, [join(root, "scripts", "check-peer-floors.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
  return { code: r.status, err: r.stderr };
}

function assertOk(r) {
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /peer-floors: OK/);
}

test("(a) pull request: a floor raised to the version the peer's pending changeset produces passes", (t) => {
  const root = fixture(t);
  raiseFloor(root);
  assertOk(run(root));
});

test("(a') pull-request checkout with no local main (detached, origin/main only) passes", (t) => {
  const origin = fixture(t);
  raiseFloor(origin);
  const root = mkdtempSync(join(tmpdir(), "peer-floors-pr-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(tmpdir(), "clone", "-q", "--no-checkout", origin, root);
  git(root, "checkout", "-q", "--detach", "origin/feature");
  for (const b of git(root, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter(Boolean)) {
    git(root, "branch", "-D", b);
  }
  assert.equal(git(root, "branch", "--list", "main").trim(), "");
  assert.notEqual(git(root, "rev-parse", "--verify", "origin/main").trim(), "");
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
  assertOk(run(root));
});

test("(b) main after the merge, changesets still pending, checkout == main: passes", (t) => {
  const root = fixture(t);
  raiseFloor(root);
  merge(root);
  assert.equal(git(root, "rev-parse", "main").trim(), git(root, "rev-parse", "HEAD").trim());
  assertOk(run(root));
});

test("(c) version commit: changesets consumed, workspace core 0.36.0, tag not cut yet: passes", (t) => {
  const root = fixture(t);
  raiseFloor(root);
  merge(root);
  versionCommit(root);
  assert.equal(git(root, "tag", "--list", "@stapel/core@0.36.0").trim(), "");
  assertOk(run(root));
});

test("inversion: on main, a floor no tag, no workspace version and no changeset produces fails", (t) => {
  const root = fixture(t);
  raiseFloor(root, { floor: "0.37.0" });
  merge(root);
  const r = run(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /no @stapel\/core@0\.37\.0 release tag and no pending changeset produces it/);
});

test("inversion: on main, the floor's version has no pending changeset for the peer: fails", (t) => {
  const root = fixture(t);
  raiseFloor(root, { coreChangeset: false });
  merge(root);
  const r = run(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /no @stapel\/core@0\.36\.0 release tag and no pending changeset produces it/);
});

test("inversion: on the version commit, a floor above the workspace version fails", (t) => {
  const root = fixture(t);
  raiseFloor(root);
  merge(root);
  versionCommit(root, { floor: "0.37.0" });
  const r = run(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /no @stapel\/core@0\.37\.0 release tag/);
});

test("inversion: a floor below the pending release that first exports the symbol fails", (t) => {
  const root = fixture(t);
  raiseFloor(root, { floor: "0.35.0" });
  merge(root);
  const r = run(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /imports `New` from @stapel\/core, which first shipped in WORKTREE.*Raise it to >=0\.36\.0/);
});

test("a changeset file whose plan cannot be read stops the gate instead of answering from tags", (t) => {
  const root = fixture(t);
  raiseFloor(root);
  write(root, ".changeset/broken.md", '---\n"@stapel/nope": minor\n---\n\nUnknown package.\n');
  const r = run(root);
  assert.equal(r.code, 1);
  assert.match(r.err, /release plan could not be read/);
});
