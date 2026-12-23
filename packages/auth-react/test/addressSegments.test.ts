/** A value inside an address stays one segment of it, whatever it contains. */
import { describe, expect, it, vi } from "vitest";
import type { StapelClient } from "@stapel/core";
import { createAuthApi } from "../src/api/authApi.js";
import type { AuthApi } from "../src/api/authApi.js";
import { authUrls } from "../src/api/urls.js";
import { createSsoFlow } from "../src/flows/ssoFlow.js";

const urls = authUrls("/auth/api/v1");

type Build = (value: string) => string;

/** Browser navigations: the builder and the address around the value. */
const BUILDERS: readonly (readonly [string, Build, Build])[] = [
  [
    "oauthAuthorize",
    (v) => urls.oauthAuthorize(v, "/after"),
    (v) => `/auth/api/v1/oauth/${v}/authorize/?redirect_uri=%2Fafter`,
  ],
  ["ssoLogin", (v) => urls.ssoLogin(v), (v) => `/auth/api/v1/sso/${v}/login/`],
  ["qrScan", (v) => urls.qrScan(v), (v) => `/auth/api/v1/qr/${v}/scan/`],
  [
    "ssoSamlMetadata",
    (v) => urls.ssoSamlMetadata(v),
    (v) => `/auth/api/v1/sso/${v}/saml/metadata/`,
  ],
];

/** The address one API call asks the client for. */
function requested(call: (api: AuthApi, value: string) => unknown): Build {
  return (value) => {
    const seen: string[] = [];
    const record = vi.fn((path: string) => {
      seen.push(path);
      return Promise.resolve({});
    });
    const client = { get: record, post: record, put: record, patch: record, delete: record };
    call(createAuthApi(client as unknown as StapelClient), value);
    expect(seen).toHaveLength(1);
    return seen[0] ?? "";
  };
}

const body = {} as never;

const CALLS: readonly (readonly [string, Build, Build])[] = [
  ["oauthUnlink", requested((a, v) => a.oauthUnlink(v)), (v) => `/oauth/links/${v}/`],
  ["verificationGet", requested((a, v) => a.verificationGet(v)), (v) => `/verification/${v}/`],
  [
    "verificationInitiate",
    requested((a, v) => a.verificationInitiate(v, "totp" as never)),
    (v) => `/verification/${v}/initiate/`,
  ],
  [
    "verificationComplete",
    requested((a, v) => a.verificationComplete(v, body)),
    (v) => `/verification/${v}/complete/`,
  ],
  ["confirmSession", requested((a, v) => a.confirmSession(v)), (v) => `/sessions/${v}/confirm/`],
  ["revokeSession", requested((a, v) => a.revokeSession(v)), (v) => `/sessions/${v}/`],
  ["qrStatus", requested((a, v) => a.qrStatus(v)), (v) => `/qr/${v}/status/`],
  ["qrConfirm", requested((a, v) => a.qrConfirm(v)), (v) => `/qr/${v}/confirm/`],
  ["qrReject", requested((a, v) => a.qrReject(v)), (v) => `/qr/${v}/reject/`],
  ["passkeyRemove", requested((a, v) => a.passkeyRemove(v)), (v) => `/passkey/${v}/`],
  ["passkeyRename", requested((a, v) => a.passkeyRename(v, "n")), (v) => `/passkey/${v}/`],
  ["ssoOrg", requested((a, v) => a.ssoOrg(v)), (v) => `/sso/orgs/${v}/`],
  ["updateSsoOrg", requested((a, v) => a.updateSsoOrg(v, body)), (v) => `/sso/orgs/${v}/`],
  ["deleteSsoOrg", requested((a, v) => a.deleteSsoOrg(v)), (v) => `/sso/orgs/${v}/`],
  [
    "putSsoOrgConfig",
    requested((a, v) => a.putSsoOrgConfig(v, body)),
    (v) => `/sso/orgs/${v}/config/`,
  ],
  [
    "patchSsoOrgConfig",
    requested((a, v) => a.patchSsoOrgConfig(v, body)),
    (v) => `/sso/orgs/${v}/config/`,
  ],
  ["removeStaffRole", requested((a, v) => a.removeStaffRole(v)), (v) => `/staff-roles/${v}/`],
  ["serviceKey", requested((a, v) => a.serviceKey(v as never)), (v) => `/service-keys/${v}`],
  [
    "replaceServiceKey",
    requested((a, v) => a.replaceServiceKey(v as never, body)),
    (v) => `/service-keys/${v}`,
  ],
  [
    "updateServiceKey",
    requested((a, v) => a.updateServiceKey(v as never, body)),
    (v) => `/service-keys/${v}`,
  ],
  [
    "deleteServiceKey",
    requested((a, v) => a.deleteServiceKey(v as never)),
    (v) => `/service-keys/${v}`,
  ],
];

/** What installations have there: slugs, provider ids, numbers, UUIDs, url-safe tokens. */
const ORDINARY: readonly string[] = [
  "acme",
  "acme-corp_2",
  "google",
  "google-oauth2",
  "linkedin_oauth2",
  "login.example",
  "42",
  "9007199254740991",
  "3f2b8c1e-9d4a-4c7b-8e21-0a5d6f7b9c10",
  "3F2B8C1E9D4A4C7B8E210A5D6F7B9C10",
  "qX_7-bZk0dWv3uYtR1sLpA9mN2cE4gHj",
  "abc~1",
];

describe.each([...BUILDERS, ...CALLS])("%s", (_name, build, around) => {
  it.each(ORDINARY)("writes %j as it is", (value) => {
    expect(build(value)).toBe(around(value));
  });

  it.each([
    ["a/b", "a%2Fb"],
    ["a?b=1", "a%3Fb%3D1"],
    ["a#b", "a%23b"],
    ["a b", "a%20b"],
    ["a%2Fb", "a%252Fb"],
    ["é", "%C3%A9"],
  ])("writes %j as one segment", (value, segment) => {
    expect(build(value)).toBe(around(segment));
  });

  // A URL parser reads `%2E` as a dot too, so the percent sign is encoded with it.
  it.each([
    [".", "%252E"],
    ["..", "%252E%252E"],
  ])("%j does not move the address up", (value, segment) => {
    expect(build(value)).toBe(around(segment));
    const resolved = new URL(build(value), "https://app.example");
    expect(resolved.pathname + resolved.search).toBe(around(segment));
  });

  it("leaves dots beside other characters, and an empty value, as they are", () => {
    for (const value of ["...", "a..b", ".a", ""]) expect(build(value)).toBe(around(value));
  });

  it("takes a number", () => {
    expect(build(42 as never)).toBe(around("42"));
  });
});

it("the SSO flow goes to the encoded address", () => {
  const redirect = vi.fn();
  const api = { client: { baseUrl: "/auth/api/v1" } } as unknown as AuthApi;
  createSsoFlow({ api, redirect }).beginLogin("a/b");
  expect(redirect.mock.calls).toEqual([["/auth/api/v1/sso/a%2Fb/login/"]]);
});
