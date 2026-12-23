/**
 * `@stapel/core/url` against `fixtures/url-cases.json`, the decision table
 * other implementations read too, and what the table cannot hold: option
 * handling, non-string inputs, lone surrogates, a page without `window`.
 * The table's format is described in the README.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LINK_SCHEMES,
  WEB_SCHEMES,
  pageOrigin,
  relativeReturnPath,
  safeHref,
  safeReturnPath,
  trustedUrl,
} from "../src/url.js";

type Text =
  | string
  | { prefix?: string; repeat: [text: string, count: number]; suffix?: string };
interface ReturnPathCase {
  id: string;
  group: string;
  raw: Text | null;
  origin: string | null;
  path: Text | null;
  relative: Text | null;
}
interface HrefCase {
  id: string;
  group: string;
  raw: Text;
  base?: string;
  schemes?: string[];
  expected: Text | null;
}
const cases = JSON.parse(
  readFileSync(`${process.cwd()}/test/fixtures/url-cases.json`, "utf8")
) as { version: number; returnPath: ReturnPathCase[]; href: HrefCase[] };

function text(value: Text): string;
function text(value: Text | null): string | null;
function text(value: Text | null): string | null {
  if (value === null || typeof value === "string") return value;
  const [part, count] = value.repeat;
  return `${value.prefix ?? ""}${part.repeat(count)}${value.suffix ?? ""}`;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("url-cases.json", () => {
  it("is the version this suite reads, with every id once", () => {
    expect(cases.version).toBe(1);
    expect(cases.returnPath.length).toBeGreaterThan(150);
    expect(cases.href.length).toBeGreaterThan(70);
    const ids = [...cases.returnPath, ...cases.href].map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(cases.returnPath)("return path $id", (row) => {
    const raw = text(row.raw);
    const path = safeReturnPath(raw, row.origin ?? undefined);
    expect(path).toBe(text(row.path));
    expect(relativeReturnPath(raw)).toBe(text(row.relative));
    // An accepted path stays itself when it is resolved again.
    if (path !== null && row.origin !== null) {
      expect(safeReturnPath(path, row.origin)).toBe(path);
    }
  });

  it.each(cases.href)("href $id", (row) => {
    const { base, schemes } = row;
    const options = {
      ...(base === undefined ? {} : { base }),
      ...(schemes === undefined ? {} : { schemes }),
    };
    const href = safeHref(text(row.raw), options);
    expect(href).toBe(text(row.expected));
    if (href !== null) expect(safeHref(href, options)).toBe(href);
  });
});

describe("return paths", () => {
  it("undefined is no path", () => {
    expect(safeReturnPath(undefined, "https://app.example")).toBeNull();
    expect(relativeReturnPath(undefined)).toBeNull();
  });

  it("a value that cannot be read as a string is no path", () => {
    const unreadable: unknown[] = [
      Symbol("/x"),
      {
        toString: () => {
          throw new Error("unreadable");
        },
      },
    ];
    for (const raw of unreadable as string[]) {
      expect(safeReturnPath(raw, "https://app.example")).toBeNull();
      expect(relativeReturnPath(raw)).toBeNull();
      expect(safeHref(raw)).toBeNull();
    }
  });

  it("a lone surrogate is encoded as the replacement character", () => {
    expect(safeReturnPath("/\ud800/x", "https://app.example")).toBe("/%EF%BF%BD/x");
    expect(relativeReturnPath("/\ud800/x")).toBe("/%EF%BF%BD/x");
  });

  it("pageOrigin is the page's origin, and undefined without a window", () => {
    expect(pageOrigin()).toBe(window.location.origin);
    expect(safeReturnPath(`${window.location.origin}/x`, pageOrigin())).toBe("/x");
    vi.stubGlobal("window", undefined);
    expect(pageOrigin()).toBeUndefined();
    expect(safeReturnPath("/inbox", pageOrigin())).toBeNull();
    expect(relativeReturnPath("/inbox")).toBe("/inbox");
  });

  it("the module loads without a window", async () => {
    vi.resetModules();
    vi.stubGlobal("window", undefined);
    const fresh = await import("../src/url.js");
    expect(fresh.safeHref("https://a.example/")).toBe("https://a.example/");
  });
});

describe("safeHref", () => {
  it.each([
    undefined,
    null,
    0,
    5,
    true,
    {},
    [],
    ["https://a.example/"],
    new URL("https://a.example/"),
    { toString: () => "https://a.example/" },
  ])("a value that is not a string is no link (%#)", (raw) => {
    expect(safeHref(raw)).toBeNull();
    expect(safeHref(raw, { base: "https://api.example/" })).toBeNull();
  });

  it("the default list is LINK_SCHEMES", () => {
    expect(LINK_SCHEMES).toEqual(["https:", "http:", "mailto:", "tel:"]);
    expect(WEB_SCHEMES).toEqual(["https:", "http:"]);
    for (const raw of ["https://a.example/", "http://a.example/", "mailto:a@b.example", "tel:+15550100"]) {
      expect(safeHref(raw)).toBe(raw);
      expect(safeHref(raw, {})).toBe(raw);
      expect(safeHref(raw, { schemes: LINK_SCHEMES })).toBe(raw);
      expect(safeHref(raw, { schemes: WEB_SCHEMES })).toBe(raw.startsWith("http") ? raw : null);
    }
  });

  it("the scheme lists cannot be changed", () => {
    for (const list of [LINK_SCHEMES, WEB_SCHEMES]) {
      expect(() => (list as string[]).push("sms:")).toThrow(TypeError);
      expect(list).not.toContain("sms:");
    }
    expect(safeHref("sms:+15550100")).toBeNull();
  });

  it("the caller's list replaces the default one", () => {
    expect(safeHref("sms:+15550100", { schemes: [...LINK_SCHEMES, "sms:"] })).toBe("sms:+15550100");
    expect(safeHref("https://a.example/", { schemes: ["sms:"] })).toBeNull();
  });

  it("a base that is not an absolute address resolves nothing", () => {
    for (const base of ["", "/v1/", "api.example"]) {
      expect(safeHref("/files/1", { base })).toBeNull();
    }
  });
});

describe("trustedUrl", () => {
  it("returns the address it was given", () => {
    for (const url of ["/x", "", "blob:https://app.example/1", "not an address"]) {
      expect(trustedUrl(url, "built-here")).toBe(url);
      expect(trustedUrl(url, "object-url")).toBe(url);
      expect(trustedUrl(url, "host-config")).toBe(url);
    }
  });
});
