/**
 * `credentials_removed` holds the documented kinds only, whichever way it
 * arrives: the address, `session.adopt()` or storage. Both report parameters
 * are taken off the address in every spelling the reader recognises.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PersistStorage } from "@stapel/core";
import { authUrls, createAuthRuntime } from "../src/index.js";
import { takeReportFromUrl } from "../src/api/urls.js";
import { authResponse, testUser } from "./helpers.js";

const BASE = "https://auth.stapel.example/auth/api/v1";
const KINDS = ["password", "passkeys", "totp", "oauth"];

afterEach(() => window.history.replaceState(null, "", "/"));

/** Open the page on `address`: what it reports, and the address left. */
function open(address: string): { report: ReturnType<typeof takeReportFromUrl>; left: string } {
  window.history.replaceState(null, "", address);
  const report = takeReportFromUrl();
  const { pathname, search, hash, href } = window.location;
  // `search` is empty for a bare "?", so the mark is looked for in `href`.
  expect(href.includes("?") && search === "" && !hash.includes("?")).toBe(false);
  return { report, left: `${pathname}${search}${hash}` };
}

describe("the values taken from the address", () => {
  it.each<[string, string[]]>([
    ["password", ["password"]],
    ["passkeys", ["passkeys"]],
    ["totp", ["totp"]],
    ["oauth", ["oauth"]],
    ["password,totp", ["password", "totp"]],
    ["password%2Coauth", ["password", "oauth"]],
    ["%70assword", ["password"]],
    ["password,badge", ["password"]],
    ["password,password", ["password"]],
    ["badge", []],
    ["", []],
    [",", []],
    ["Password", []],
    ["%20password", []],
    ["password+", []],
    ["password;totp", []],
    ["password%20totp", []],
    ["password|totp", []],
    ["password".repeat(40), []],
  ])("credentials_removed=%s", (value, kept) => {
    const { report, left } = open(`/app?a=1&credentials_removed=${value}`);
    expect(report?.credentials ?? []).toEqual(kept);
    expect(left).toBe("/app?a=1");
  });

  it.each<[string, string[]]>([
    ["credentials_removed=totp&credentials_removed=password", ["password", "totp"]],
    ["credentials_removed=badge&credentials_removed=password", ["password"]],
    ["credentials_removed=password&credentials_removed=", ["password"]],
    ["credentials_removed=password&credentials%5Fremoved=oauth", ["password", "oauth"]],
  ])("a repeated parameter keeps the known values: %s", (query, kept) => {
    const { report, left } = open(`/app?${query}`);
    expect(report?.credentials).toEqual(kept);
    expect(left).toBe("/app");
  });

  it("an address with nothing accepted reports nothing", () => {
    expect(open("/app?credentials_removed=badge").report).toBeUndefined();
    expect(open("/app?contact_released_from_another_account=no").report).toBeUndefined();
  });
});

describe("the spellings of a parameter name", () => {
  it.each([
    "credentials_removed",
    "credentials%5Fremoved",
    "credentials%5fremoved",
    "%63redentials_removed",
    "c%72eden%74ials%5Fremov%65d",
    "%63%72%65%64%65%6E%74%69%61%6c%73%5f%72%65%6D%6f%76%65%64",
  ])("%s", (name) => {
    const { report, left } = open(`/app?${name}=password#part`);
    expect(report?.credentials).toEqual(["password"]);
    expect(left).toBe("/app#part");
  });

  it.each([
    "contact_released_from_another_account",
    "contact%5Freleased%5ffrom_another%5Faccount",
    "%63ontact_released_from_another_accoun%74",
  ])("%s", (name) => {
    const { report, left } = open(`/app?${name}=true`);
    expect(report?.released).toBe(true);
    expect(left).toBe("/app");
  });

  it.each([
    "credentials%255Fremoved=password",
    "Credentials_removed=password",
    "credentials+removed=password",
    "credentials_removed%3Dpassword",
    "xcredentials_removed=password",
  ])("another parameter stays: %s", (query) => {
    const { report, left } = open(`/app?${query}`);
    expect(report).toBeUndefined();
    expect(left).toBe(`/app?${query}`);
  });
});

describe("the rest of the address", () => {
  it.each<[string, string]>([
    ["/app?credentials_removed=password", "/app"],
    ["/app?credentials_removed", "/app"],
    ["/app?credentials_removed=password&", "/app"],
    ["/app?z=%7e+1&credentials%5Fremoved=totp&a=%2F&a=2&flag", "/app?z=%7e+1&a=%2F&a=2&flag"],
    ["/app?b=2&credentials_removed=password&credentials_removed=totp&a=1#h", "/app?b=2&a=1#h"],
    ["/app?credentials_removed=password&next=%2Fa%3Fb%3D1", "/app?next=%2Fa%3Fb%3D1"],
    ["/app?a=1#/route?credentials_removed=password", "/app?a=1#/route?credentials_removed=password"],
    ["/app#credentials_removed=password", "/app#credentials_removed=password"],
  ])("%s", (address, left) => {
    expect(open(address).left).toBe(left);
  });

  it("the next round trip starts without either parameter, however spelled", () => {
    const to = (redirect: string): string | null =>
      new URL(authUrls(BASE).oauthAuthorize("google", redirect)).searchParams.get("redirect_uri");
    expect(to("/in?a=%2f&credentials%5Fremoved=password&contact_released%5ffrom_another_account=true#x")).toBe(
      "/in?a=%2f#x"
    );
    expect(to("https://app.example/in?%63redentials_removed=totp")).toBe("https://app.example/in");
    expect(to("/in?a=1&")).toBe("/in?a=1&");
  });
});

function storageOf(stored?: unknown): PersistStorage {
  const map = new Map<string, unknown>(stored === undefined ? [] : [["stapel-auth:session", stored]]);
  return {
    get: (key: string) => Promise.resolve(map.get(key)),
    set: (key: string, value: unknown) => Promise.resolve(void map.set(key, value)),
    del: (key: string) => Promise.resolve(void map.delete(key)),
    keys: () => Promise.resolve([...map.keys()]),
  } as PersistStorage;
}

describe("the values given to adopt()", () => {
  it.each<[unknown, string[] | undefined]>([
    [["password"], ["password"]],
    [["oauth", "password", "passkeys", "totp", "totp"], KINDS],
    [["badge", "password"], ["password"]],
    [["badge"], undefined],
    [["password,totp"], undefined],
    [[""], undefined],
    [[null, 1, {}], undefined],
    ["password", undefined],
    [null, undefined],
  ])("%j", (value, kept) => {
    const { session } = createAuthRuntime({ baseUrl: BASE });
    session.adopt({ ...authResponse("LOGGED_IN"), credentials_removed: value as string[] });
    expect(session.getState().credentialsRemoved).toEqual(kept);
  });
});

describe("the values restored from storage", () => {
  const tokens = { access: "a", refresh: "r" };

  it.each<[unknown, string[] | undefined]>([
    [["totp"], ["totp"]],
    [["badge", "password"], ["password"]],
    [["badge"], undefined],
    [["password,totp"], undefined],
    ["password", undefined],
    [{ length: 1 }, undefined],
    [[], undefined],
  ])("%j", async (removedCredentials, kept) => {
    const storage = storageOf({ user: testUser(), tokens, removedCredentials });
    const { session } = createAuthRuntime({ baseUrl: BASE, storage });
    await session.restore();
    expect(session.getState().credentialsRemoved).toEqual(kept);
  });
});

describe("the list", () => {
  it("is the one the generated contract documents", () => {
    const schema = readFileSync(resolve(__dirname, "../src/api/generated/schema.ts"), "utf8");
    const documented = /removed credentials somebody had set[^(]*\(([^)]*)\)[^\n]*\n\s*credentials_removed\?/.exec(
      schema
    )?.[1];
    const { session } = createAuthRuntime({ baseUrl: BASE });
    session.adopt({ ...authResponse("LOGGED_IN"), credentials_removed: documented?.split(", ") ?? [] });
    expect(session.getState().credentialsRemoved).toEqual(documented?.split(", "));
    expect(documented?.split(", ")).toEqual(KINDS);
  });
});
