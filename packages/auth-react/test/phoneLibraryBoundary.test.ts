/**
 * The phone library is opt-in: one module imports it, in its `min` build, and
 * the root entry does not reach that module.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(process.cwd(), "src");
const IMPORT = /(?:from|import)\s*\(?\s*"([^"]+)"/g;

function specifiers(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(IMPORT)].map((match) => match[1] ?? "");
}

function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [join(SRC, entry)];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of specifiers(file).filter((s) => s.startsWith("."))) {
      const base = resolve(dirname(file), specifier.replace(/\.js$/, ""));
      const hit = [`${base}.ts`, `${base}.tsx`].find((path) => sources.includes(path));
      if (hit !== undefined) queue.push(hit);
    }
  }
  return seen;
}

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((path) => /\.tsx?$/.test(path))
  .map((path) => join(SRC, path));
const PHONE_MODULE = join(SRC, "model/phoneNumber.ts");

describe("the phone library boundary", () => {
  it("one module imports it, and only the min build", () => {
    const importers = sources.flatMap((file) =>
      specifiers(file)
        .filter((specifier) => specifier.startsWith("libphonenumber-js"))
        .map((specifier) => `${relative(SRC, file)}: ${specifier}`)
    );
    expect(new Set(importers)).toEqual(new Set(["model/phoneNumber.ts: libphonenumber-js/min"]));
  });

  it("the root entry and the locales do not reach it; /phone and /default do", () => {
    for (const entry of ["index.ts", "i18n/ru.ts", "i18n/es.ts"]) {
      expect(reachable(entry).has(PHONE_MODULE), entry).toBe(false);
    }
    for (const entry of ["phone.ts", "default/index.ts"]) {
      expect(reachable(entry).has(PHONE_MODULE), entry).toBe(true);
    }
  });
});
