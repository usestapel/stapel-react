// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The published package is headless and carries nothing it does not run:
 * no showcase/demo tooling, no component library in its dependency graph,
 * and every file a host imports is in the tarball. Runs after `build`
 * (`test:pack`), against the packed file list — the ground truth, not the
 * config. The repo-wide `pnpm check:headless` walks the built module graph
 * across packages; this test is the package's own floor under it.
 */
const PKG_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(PKG_DIR, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  exports: Record<string, string | { types: string; default: string }>;
  files?: string[];
};

const COMPONENT_LIBRARIES = /^(antd|@ant-design\/|@mui\/|@stapel\/tokens-antd|@stapel\/showcase)/;

function packedPaths(): string[] {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: PKG_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return (JSON.parse(out)[0].files as { path: string }[]).map((f) => f.path);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("published package is headless and complete", () => {
  it("declares no component library or showcase as a dependency or peer", () => {
    const runtime = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) });
    expect(runtime.filter((name) => COMPONENT_LIBRARIES.test(name))).toEqual([]);
  });

  it("ships no /default skin entry", () => {
    expect(Object.keys(pkg.exports).filter((k) => k.startsWith("./default"))).toEqual([]);
  });

  it("no built module imports a component library", () => {
    const offenders = walk(resolve(PKG_DIR, "dist"))
      .filter((f) => f.endsWith(".js") || f.endsWith(".d.ts"))
      .filter((f) => {
        const src = readFileSync(f, "utf8");
        return [...src.matchAll(/from\s+["']([^"']+)["']/g)].some((m) => COMPONENT_LIBRARIES.test(m[1] ?? ""));
      });
    expect(offenders).toEqual([]);
  });

  it("the tarball carries every exported file and no demo/showcase", () => {
    const paths = packedPaths();
    for (const target of Object.values(pkg.exports)) {
      const files = typeof target === "string" ? [target] : [target.types, target.default];
      for (const file of files) expect(paths, file).toContain(file.replace(/^\.\//, ""));
    }
    expect(paths.filter((p) => /(^|\/)demo(\/|\.)/i.test(p))).toEqual([]);
    expect(paths.filter((p) => /showcase/i.test(p))).toEqual([]);
  }, 30_000);
});
