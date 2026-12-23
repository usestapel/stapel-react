import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  attributionQuery,
  authUrls,
  safeNextPath,
  safeScanRedirect,
  validRedirectUrl,
} from "../src/api/urls.js";
import { BASE, makeApi } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("authApi", () => {
  it("sends the CSRF header on mutations and parses capabilities", async () => {
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json({
          registration: {
            phone: true,
            email: true,
            password: false,
            oauth: [],
            sso: true,
            anonymous: true,
          },
          login: {
            phone: true,
            email: true,
            password: true,
            oauth: [{ id: "google", name: "Google" }],
            sso: true,
            qr: true,
            passkey: true,
            magic_link: true,
          },
        })
      ),
      http.delete(`${BASE}/sessions/abc/`, ({ request }) => {
        expect(request.headers.get("x-requested-with")).toBe("XMLHttpRequest");
        return HttpResponse.json({ status: "revoked" });
      })
    );
    const api = makeApi();
    const caps = await api.capabilities();
    expect(caps.login.oauth[0]?.id).toBe("google");
    await expect(api.revokeSession("abc")).resolves.toEqual({ status: "revoked" });
  });

  it("reads the JWT status probe without minting anything", async () => {
    // stapel-auth 0.43.0. `AllowAny`, so it answers before a session exists —
    // and it must be a plain GET: a probe that refreshed a token would turn
    // "am I signed in" into a side effect.
    let seenMethod = "";
    server.use(
      http.get(`${BASE}/jwt/status/`, ({ request }) => {
        seenMethod = request.method;
        return HttpResponse.json({
          authenticated: true,
          profile: { id: "u-1", display_name: "Ada" },
          tokens: {
            access_token_valid: true,
            refresh_token_valid: true,
            access_token_exp: 1_790_000_000,
            refresh_token_exp: 1_790_600_000,
          },
        });
      })
    );
    const api = makeApi();
    const status = await api.jwtStatus();
    expect(seenMethod).toBe("GET");
    expect(status.authenticated).toBe(true);
    expect(status.tokens?.access_token_valid).toBe(true);
    expect(status.tokens?.refresh_token_exp).toBe(1_790_600_000);
    // The presenter is the deployment's, so the profile stays an open object.
    expect(status.profile?.["display_name"]).toBe("Ada");
  });

  it("reports a tokenless request as unauthenticated, with a message", async () => {
    server.use(
      http.get(`${BASE}/jwt/status/`, () =>
        HttpResponse.json({
          authenticated: false,
          message: "No tokens presented",
        })
      )
    );
    const status = await makeApi().jwtStatus();
    expect(status.authenticated).toBe(false);
    expect(status.tokens).toBeUndefined();
    expect(status.message).toBe("No tokens presented");
  });

  it("unwraps the passkey list envelope", async () => {
    server.use(
      http.get(`${BASE}/passkey/`, () =>
        HttpResponse.json({
          passkeys: [
            {
              id: "p1",
              device_name: "Touch ID",
              aaguid: "x",
              transports: ["internal"],
              created_at: "2026-01-01T00:00:00Z",
              last_used_at: null,
            },
          ],
        })
      )
    );
    const list = await makeApi().passkeys();
    expect(list).toHaveLength(1);
    expect(list[0]?.device_name).toBe("Touch ID");
  });
});

describe("browser-redirect URL builders", () => {
  it("builds authorize / sso / qr-scan URLs", () => {
    const u = authUrls("/auth/api/v1");
    expect(u.oauthAuthorize("google", "https://app/after")).toBe(
      "/auth/api/v1/oauth/google/authorize/?redirect_uri=https%3A%2F%2Fapp%2Fafter"
    );
    expect(u.ssoLogin("acme")).toBe("/auth/api/v1/sso/acme/login/");
    expect(u.qrScan("k1")).toBe("/auth/api/v1/qr/k1/scan/");
  });

  /**
   * A full-page navigation has one channel for anything the host needs to say
   * on the way out, and the thing a storefront needs to say at this door is
   * where the sign-up came from — captured on the landing page, navigations
   * earlier. Before this the host either hand-built the URL or smuggled the
   * tags inside `redirect_uri`, where they came back on its own address.
   */
  it("carries the host's extra query parameters through the authorize door", () => {
    const u = authUrls("/auth/api/v1");
    const href = u.oauthAuthorize("google", {
      redirect_uri: "https://app/after",
      params: {
        click_id: "EAIaIQ+bo/gus",
        click_id_type: "gclid",
        captured_at: "2026-09-06T10:00:00Z",
        utm_source: "google",
      },
    });
    const url = new URL(href, "https://app");
    expect(url.pathname).toBe("/auth/api/v1/oauth/google/authorize/");
    // Every value survives the round trip through the encoder, punctuation
    // included — the whole reason this is not a string the host concatenates.
    expect(url.searchParams.get("redirect_uri")).toBe("https://app/after");
    expect(url.searchParams.get("click_id")).toBe("EAIaIQ+bo/gus");
    expect(url.searchParams.get("click_id_type")).toBe("gclid");
    expect(url.searchParams.get("captured_at")).toBe("2026-09-06T10:00:00Z");
    expect(url.searchParams.get("utm_source")).toBe("google");
    // The address stays this module's: `redirect_uri` is written first and a
    // host cannot displace it from `params`.
    expect(href.indexOf("redirect_uri=")).toBeLessThan(href.indexOf("click_id="));
  });

  it("refuses to let params overwrite the redirect it was given", () => {
    const href = authUrls("/auth/api/v1").oauthAuthorize("google", {
      redirect_uri: "https://app/after",
      params: { redirect_uri: "https://evil.example/steal" },
    });
    const url = new URL(href, "https://app");
    expect(url.searchParams.getAll("redirect_uri")).toEqual([
      "https://app/after",
    ]);
    expect(href).not.toContain("evil.example");
  });

  it("still takes a bare string, byte for byte as before", () => {
    expect(
      authUrls("/auth/api/v1").oauthAuthorize("google", {
        redirect_uri: "https://app/after",
      })
    ).toBe(
      authUrls("/auth/api/v1").oauthAuthorize("google", "https://app/after")
    );
  });
});

/**
 * The authorize door has no request body, so stapel-auth reads the attribution
 * off the query string instead (`attribution_from_query`) and parks it in the
 * flow state the callback already opens. These are the exact key names that
 * function reads — asserted here rather than trusted, because a key this side
 * spells differently is not an error anywhere: the server finds nothing, drops
 * the record, and the sign-in succeeds with the campaign unattributed.
 */
describe("attributionQuery — the object as the flat query the door reads", () => {
  it("names every field the way attribution_from_query() reads it", () => {
    expect(
      attributionQuery({
        click_id: "EAIaIQ",
        click_id_type: "gclid",
        captured_at: "2026-09-06T10:00:00Z",
        utm: {
          source: "google",
          medium: "cpc",
          campaign: "spring",
          term: "boots",
          content: "hero",
        },
      })
    ).toEqual({
      click_id: "EAIaIQ",
      click_id_type: "gclid",
      captured_at: "2026-09-06T10:00:00Z",
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "spring",
      utm_term: "boots",
      utm_content: "hero",
    });
  });

  /**
   * 0.34.3 widened the enum past the three Google Ads flavours. A pair that
   * transcribes the wire shape by hand goes on refusing the other three at the
   * type level long after the server accepts them, which is why the type is
   * now derived — this asserts the widening actually reaches the door.
   */
  it("carries a yclid, an fbclid and a ttclid", () => {
    for (const type of ["yclid", "fbclid", "ttclid"] as const) {
      expect(
        attributionQuery({
          click_id: "abc",
          click_id_type: type,
          captured_at: "2026-09-06T10:00:00Z",
        })
      ).toEqual({
        click_id: "abc",
        click_id_type: type,
        captured_at: "2026-09-06T10:00:00Z",
      });
    }
  });

  /**
   * A landing with no click id at all — an email campaign, a price aggregator
   * — still names its channel. Before 0.34.3 the server refused this record
   * and every one of those accounts was reported as direct traffic.
   */
  it("writes a UTM-only record, with no identifier keys at all", () => {
    const query = attributionQuery({
      captured_at: "2026-09-06T10:00:00Z",
      utm: { source: "newsletter", medium: "email" },
    });
    expect(query).toEqual({
      captured_at: "2026-09-06T10:00:00Z",
      utm_source: "newsletter",
      utm_medium: "email",
    });
    expect("click_id" in query).toBe(false);
    expect("click_id_type" in query).toBe(false);
  });

  /**
   * The server strips a blank identifier to absence before it validates, so a
   * capture library that writes `""` for "the URL had none" means the same
   * thing as one that omits the key. Writing the blank anyway would only make
   * the address longer for a value the server throws away.
   */
  it("treats blank and null the same as absent", () => {
    expect(
      attributionQuery({
        click_id: "",
        captured_at: "2026-09-06T10:00:00Z",
        utm: { source: "aggregator", medium: "" },
      })
    ).toEqual({
      captured_at: "2026-09-06T10:00:00Z",
      utm_source: "aggregator",
    });
    expect(
      attributionQuery({ captured_at: "2026-09-06T10:00:00Z", utm: null })
    ).toEqual({ captured_at: "2026-09-06T10:00:00Z" });
  });

  it("survives the authorize builder's encoder intact", () => {
    const url = new URL(
      authUrls("/auth/api/v1").oauthAuthorize("google", {
        redirect_uri: "https://app/after",
        params: attributionQuery({
          click_id: "EAIaIQ+bo/gus",
          click_id_type: "yclid",
          captured_at: "2026-09-06T10:00:00Z",
          utm: { source: "yandex direct" },
        }),
      }),
      "https://app"
    );
    expect(url.searchParams.get("redirect_uri")).toBe("https://app/after");
    expect(url.searchParams.get("click_id")).toBe("EAIaIQ+bo/gus");
    expect(url.searchParams.get("click_id_type")).toBe("yclid");
    expect(url.searchParams.get("utm_source")).toBe("yandex direct");
  });
});

describe("otpVerify carries the landing page's attribution", () => {
  /**
   * The verify call is the one that REGISTERS on this channel, so it is the
   * only place an advertising capture can be attached to the account it
   * created. Asserted on the WIRE — the body the server would parse — because
   * the value's whole job is to be a key in that JSON.
   */
  it("puts the object on the wire verbatim when the caller has one", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${BASE}/email/verify/`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ status: "LOGGED_IN", user: { id: "u1" } });
      })
    );
    await makeApi().otpVerify("email", "a@b.com", "123456", {
      attribution: {
        click_id: "EAIaIQ",
        click_id_type: "gclid",
        captured_at: "2026-09-06T10:00:00Z",
        utm: { source: "google", campaign: "spring" },
      },
    });
    expect(body).toEqual({
      email: "a@b.com",
      code: "123456",
      attribution: {
        click_id: "EAIaIQ",
        click_id_type: "gclid",
        captured_at: "2026-09-06T10:00:00Z",
        utm: { source: "google", campaign: "spring" },
      },
    });
  });

  it("adds NO key at all when the caller has none", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(`${BASE}/phone/verify/`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ status: "LOGGED_IN", user: { id: "u1" } });
      })
    );
    await makeApi().otpVerify("phone", "+79990000000", "123456");
    expect(body).toEqual({ phone: "+79990000000", code: "123456" });
    expect(body === null ? [] : Object.keys(body)).not.toContain("attribution");
  });
});

describe("authApi — OAuth account links (§0.5.9's /oauth/links/ trio)", () => {
  it("oauthLinks unwraps the `links` envelope", async () => {
    server.use(
      http.get(`${BASE}/oauth/links/`, () =>
        HttpResponse.json({
          links: [
            {
              provider: "google",
              email: "a@b.com",
              display_name: "Ada",
              linked_at: "2026-01-01T00:00:00Z",
              primary: true,
            },
          ],
        })
      )
    );
    const api = makeApi();
    const links = await api.oauthLinks();
    expect(links).toHaveLength(1);
    expect(links[0]?.provider).toBe("google");
    expect(links[0]?.primary).toBe(true);
  });

  it("oauthLink posts { provider, access_token } and unwraps the response", async () => {
    server.use(
      http.post(`${BASE}/oauth/links/`, async ({ request }) => {
        expect(await request.json()).toEqual({ provider: "github", access_token: "tok" });
        return HttpResponse.json({
          links: [
            { provider: "github", email: null, display_name: "gh", linked_at: null, primary: false },
          ],
        });
      })
    );
    const api = makeApi();
    const links = await api.oauthLink("github", "tok");
    expect(links[0]?.provider).toBe("github");
  });

  it("oauthUnlink deletes /oauth/links/{provider}/", async () => {
    let called = false;
    server.use(
      http.delete(`${BASE}/oauth/links/github/`, () => {
        called = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const api = makeApi();
    await api.oauthUnlink("github");
    expect(called).toBe(true);
  });
});

describe("return-path validation (auth-sa.md §19.2)", () => {
  it("validRedirectUrl accepts single-slash relative paths only", () => {
    expect(validRedirectUrl("/app")).toBe("/app");
    expect(validRedirectUrl("//other.example")).toBeNull();
    expect(validRedirectUrl("https://other.example")).toBeNull();
  });

  it("safeNextPath reduces same-origin, rejects cross-origin", () => {
    const origin = "https://app.example";
    expect(safeNextPath("/meetings/1", origin)).toBe("/meetings/1");
    expect(safeNextPath("https://app.example/x?y=1", origin)).toBe("/x?y=1");
    expect(safeNextPath("https://other.example/x", origin)).toBeNull();
    expect(safeNextPath("//other.example", origin)).toBeNull();
  });

  const OWN = "https://app.example";
  /** What a page reads from `?next=`. */
  const decoded = (value: string): string =>
    new URLSearchParams(`next=${value}`).get("next") ?? "";
  const REFUSED: readonly string[] = [
    "/\\other.example",
    decoded("/%5Cother.example"),
    "/\t/other.example",
    "/\n/other.example",
    "/\r\\other.example",
    ".//other.example",
    "\\.\\\\other.example",
    `${OWN}//other.example`,
    "//other.example",
    "///other.example",
    "\\\\other.example",
    " //other.example",
    "https://other.example",
    `${OWN}@other.example`,
    `${OWN}.other.example`,
    "javascript:alert(1)",
    "data:text/html,x",
    "",
    "/.//other.example",
    "/x/..//other.example",
    "/\\",
    "\\/",
    "\\\\",
    "\\/other.example",
    "HtTpS://other.example",
    "JaVaScRiPt:alert(1)",
    "//user@other.example",
    "https://user@other.example",
    "https://app.example:8443/x",
    "http://app.example/x",
    "//app.example:8443/x",
    "blob:https://app.example/1-2",
    "/%2e%2e//other.example",
    "/.//x",
    "/x/..//x",
    `${OWN}//x`,
    "//origin.invalid/x",
    "//ORIGIN.invalid",
    "/\\origin.invalid/x",
    "/\t/origin.invalid/x",
    "/\r\n\\origin.invalid/x",
  ];
  /** Every control character, and the space. */
  const BLANKS: readonly string[] = Array.from({ length: 0x21 }, (_, code) =>
    String.fromCharCode(code)
  );
  const FOLLOWED: readonly (readonly [string, string])[] = [
    ["/inbox", "/inbox"],
    ["/a?x=1&y=2#h", "/a?x=1&y=2#h"],
    ["/@name", "/@name"],
    ["/login?next=//other.example", "/login?next=//other.example"],
    [decoded("/%252F%252Fother.example"), "/%2F%2Fother.example"],
    ["/a b", "/a%20b"],
    ["/é", "/%C3%A9"],
  ];

  it.each(REFUSED)("%j is refused once resolved", (raw) => {
    expect(safeNextPath(raw, OWN)).toBeNull();
    expect(validRedirectUrl(raw)).toBeNull();
  });

  it.each(BLANKS)("%j in front of the leading slashes changes nothing", (blank) => {
    for (const raw of [`${blank}//other.example`, `${blank}${blank}/\\other.example`]) {
      expect(safeNextPath(raw, OWN)).toBeNull();
      expect(validRedirectUrl(raw)).toBeNull();
    }
    expect(safeNextPath(`${blank}/inbox`, OWN)).toBe("/inbox");
  });

  it.each(BLANKS)("%j inside the leading slashes never leads to another origin", (blank) => {
    // A browser drops these three wherever they are; the others stay, encoded,
    // as the first segment of an own path.
    const dropped = blank === "\t" || blank === "\n" || blank === "\r";
    for (const slash of ["/", "\\"]) {
      const raw = `/${blank}${slash}other.example`;
      const own = `/${encodeURIComponent(blank)}/other.example`;
      expect(safeNextPath(raw, OWN)).toBe(dropped ? null : own);
      expect(validRedirectUrl(raw)).toBe(dropped ? null : own);
      expect(new URL(raw, OWN).origin === OWN).toBe(!dropped);
    }
  });

  it.each(FOLLOWED)("%j is followed as %j", (raw, path) => {
    expect(safeNextPath(raw, OWN)).toBe(path);
    expect(validRedirectUrl(raw)).toBe(path);
    // The path stays itself when a browser resolves it again.
    expect(new URL(path, OWN).href).toBe(`${OWN}${path}`);
  });

  it("an absolute address of the own origin is a path for safeNextPath only", () => {
    expect(safeNextPath(`${OWN}/x?y=1#z`, OWN)).toBe("/x?y=1#z");
    expect(safeNextPath(OWN, OWN)).toBe("/");
    expect(safeNextPath(`${OWN}:443/x`, OWN)).toBe("/x");
    expect(safeNextPath("HTTPS://APP.example/x", OWN)).toBe("/x");
    expect(validRedirectUrl(`${OWN}/x?y=1#z`)).toBeNull();
  });

  it("safeNextPath takes the page's origin, and refuses all without one", () => {
    expect(safeNextPath(`${window.location.origin}/x`)).toBe("/x");
    vi.stubGlobal("window", undefined);
    try {
      expect(safeNextPath("/inbox")).toBeNull();
      expect(safeNextPath("/inbox", OWN)).toBe("/inbox");
      expect(validRedirectUrl("/inbox")).toBe("/inbox");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("safeScanRedirect only accepts same-origin /auth/api/v1/qr/ paths", () => {
    const origin = "https://app.example";
    expect(
      safeScanRedirect("https://app.example/auth/api/v1/qr/k/scan/", origin)
    ).toBe("https://app.example/auth/api/v1/qr/k/scan/");
    expect(safeScanRedirect("https://app.example/other", origin)).toBeNull();
    expect(safeScanRedirect("https://other.example/auth/api/v1/qr/k/", origin)).toBeNull();
  });
});
