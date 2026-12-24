/**
 * URL builders for the **browser-redirect** auth endpoints (auth-sa.md §7/§8/
 * §15/§18). These must never be called with `fetch` — they are full-page
 * navigations. Callers do `window.location.assign(authUrls(...).xyz)`.
 *
 * Plus the two return-path validation helpers of auth-sa.md §19.2. Every new
 * `?somewhere=` parameter that ends up in `location.href`/`navigate()` must
 * pass through one of these rather than trust raw input.
 */

import { pageOrigin, relativeReturnPath, safeReturnPath } from "@stapel/core/url";
import type { SignupAttribution } from "./types.js";

function trimBase(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

/**
 * One segment of an address, whatever the value contains. A dot-only value is
 * encoded twice: a URL parser reads `%2E` as a dot, so once would still move
 * the address up.
 */
export function segment(value: string | number): string {
  return encodeURIComponent(value).replace(/^\.\.?$/, (dots) => dots.replace(/\./g, "%252E"));
}

/**
 * The five campaign tags stapel-auth's `attribution_from_query()` reads, in
 * the order the module lists them. A closed list on purpose: these five are
 * columns on the server's row, and a tag outside them has nowhere to land, so
 * inventing a sixth key here would put a parameter on the door that is read by
 * nothing.
 */
const UTM_KEYS = ["source", "medium", "campaign", "term", "content"] as const;

/**
 * A {@link SignupAttribution} as the FLAT query the authorize door reads.
 *
 * The OAuth round trip has no request body — the browser is sent to the
 * provider and comes back on a URL only the provider controls — so stapel-auth
 * takes the object apart on the way out instead: `click_id`, `click_id_type`,
 * `captured_at` and `utm_<tag>` as top-level query parameters, which
 * `attribution_from_query()` reassembles and parks in the same server-side
 * state entry that already pins the flow. The identifier never travels through
 * the provider and the client never re-presents it at the callback.
 *
 * Empty and absent are the same statement here and are written as absence: the
 * server strips a blank `click_id` to nothing before it validates (its
 * `_without_blank_identifier`), so a key carrying `""` and a missing key mean
 * the same thing, and the shorter address is the one that survives being read
 * in a browser bar.
 *
 * What this does NOT do is judge the record. A record the server will refuse —
 * an identifier with no type, a type with no identifier, neither of those and
 * no `utm.source` — is still written to the query verbatim, because the door
 * answers a malformed tag by DROPPING it with a log line and signing the
 * person in anyway (a marketing tag must never take a sign-in down). Silently
 * repairing it here would only hide, from the one place that logs it, that the
 * host's capture is broken.
 */
export function attributionQuery(
  attribution: SignupAttribution
): Record<string, string> {
  const query: Record<string, string> = {};
  const write = (key: string, value: string | undefined | null): void => {
    if (value !== undefined && value !== null && value !== "") query[key] = value;
  };
  write("click_id", attribution.click_id);
  write("click_id_type", attribution.click_id_type);
  write("captured_at", attribution.captured_at);
  const utm = attribution.utm;
  if (utm !== undefined && utm !== null) {
    for (const tag of UTM_KEYS) write(`utm_${tag}`, utm[tag]);
  }
  return query;
}

/**
 * Where an OAuth round trip comes back to, and WHAT ELSE it carries.
 *
 * The authorize door is a full-page navigation, so the query string is the
 * only channel a browser has for saying anything on the way out — and the one
 * thing a storefront needs to say there is where this sign-up CAME FROM. An
 * advertising click identifier is captured on the landing page, minutes and
 * several navigations before the person presses "continue with Google", and
 * it has to survive the provider round trip to be attached to the account the
 * round trip creates (stapel-auth ≥0.34 reads these back off the state it
 * round-trips and stores them against a registration).
 *
 * Until this existed the builder took a bare `redirect_uri` and nothing else,
 * so a host with attribution to pass had two options, both bad: hand-build the
 * URL (and lose the encoding this module owns) or smuggle the tags INSIDE the
 * `redirect_uri`, where they came back as query parameters of the host's own
 * landing route and had to be scrubbed off before the address was shown.
 *
 * `params` is written verbatim, each value encoded — the keys are the
 * backend's (`click_id`, `click_id_type`, `captured_at`, `utm_source` …), not
 * this module's, because which tags a deployment collects is a deployment
 * fact and a fixed list here would be one more thing to release.
 */
export interface OauthAuthorizeTarget {
  /** Where the provider redirects back to. */
  readonly redirect_uri: string;
  /**
   * Extra query parameters for the authorize door. `redirect_uri` is written
   * from the field above and cannot be overridden here — one address, one
   * owner. An empty value is still written: "" is a value the server can read,
   * and dropping it would be this module editing the host's statement.
   */
  readonly params?: Readonly<Record<string, string>>;
}

export interface AuthUrls {
  /**
   * Server-side OAuth redirect (auth-sa.md §7 option A).
   *
   * A bare string is the redirect URI, exactly as before. An
   * {@link OauthAuthorizeTarget} is the same address plus whatever else the
   * host needs the door to carry — see that type.
   */
  oauthAuthorize(
    provider: string,
    target: string | OauthAuthorizeTarget
  ): string;
  /** Enterprise SSO login redirect (auth-sa.md §18.1 step 2). */
  ssoLogin(orgSlug: string): string;
  /** The URL embedded in a QR image — opened by the scanner's browser only. */
  qrScan(key: string): string;
  /** SP metadata URL surfaced to a customer's IT admin (auth-sa.md §18.4). */
  ssoSamlMetadata(orgSlug: string): string;
}

/** What the redirect of a sign-in adds when `AuthResponse` would carry the same fields. */
const CONTACT_RELEASED_PARAM = "contact_released_from_another_account";
const CREDENTIALS_REMOVED_PARAM = "credentials_removed";

/** The kinds the contract documents for `credentials_removed`. */
const CREDENTIAL_KINDS: readonly string[] = ["password", "passkeys", "totp", "oauth"];

/** The documented kinds among `listed`, each once; anything else is dropped. */
export function knownCredentials(listed: unknown): readonly string[] {
  return Array.isArray(listed) ? CREDENTIAL_KINDS.filter((kind) => listed.includes(kind)) : [];
}

/**
 * The report parameters of `address`, and the address without them. Only the
 * query is read; every other parameter keeps its place and its spelling.
 */
function splitReport(address: string) {
  // The first "?" before any "#" begins the query; the pattern matches every string.
  const [, path = "", query = "", hash = ""] = /^([^?#]*)(\?[^#]*)?(.*)$/s.exec(address) ?? [];
  const released: string[] = [];
  const credentials: string[] = [];
  const parts = query.slice(1).split("&");
  const kept = parts.filter((part) => {
    // The leading "&" keeps a "?" that begins the part.
    const read = new URLSearchParams(`&${part}`);
    const state = read.get(CONTACT_RELEASED_PARAM);
    const listed = read.get(CREDENTIALS_REMOVED_PARAM);
    if (state !== null) released.push(state);
    // A redirect lists the kinds comma-separated.
    if (listed !== null) credentials.push(...listed.split(","));
    return state === null && listed === null;
  });
  const found = kept.length < parts.length;
  const rest = kept.join("&");
  return {
    found,
    released,
    credentials,
    // The outcome of an earlier round trip must not ride into the next one.
    address: found ? `${path}${rest && `?${rest}`}${hash}` : address,
  };
}

/** What a sign-in reports besides the session, once. */
export interface SignInReport {
  /** The contact just proven was removed from another account. */
  readonly released: boolean;
  /** Credentials the sign-in removed from this account. */
  readonly credentials: readonly string[];
}

/**
 * What the redirect to the current address reported, if anything. Its parameters
 * are taken off the address, so a reload does not report it again.
 */
export function takeReportFromUrl(): SignInReport | undefined {
  if (typeof window === "undefined") return undefined;
  const read = splitReport(window.location.href);
  if (!read.found) return undefined;
  window.history.replaceState(window.history.state, "", read.address);
  const released = read.released[0] === "true";
  const credentials = knownCredentials(read.credentials);
  return released || credentials.length > 0 ? { released, credentials } : undefined;
}

/** Build the browser-redirect URLs against a client base URL (e.g. `/auth/api`). */
export function authUrls(baseUrl: string): AuthUrls {
  const base = trimBase(baseUrl);
  return {
    oauthAuthorize: (provider, target) => {
      const redirectUri = splitReport(
        typeof target === "string" ? target : target.redirect_uri
      ).address;
      // `redirect_uri` stays FIRST and stays this module's: the extra tags are
      // appended after it and cannot displace it, whatever the host puts in
      // `params`.
      const query = new URLSearchParams({ redirect_uri: redirectUri });
      if (typeof target !== "string" && target.params !== undefined) {
        for (const [key, value] of Object.entries(target.params)) {
          if (key === "redirect_uri") continue;
          query.append(key, value);
        }
      }
      // `URLSearchParams` writes a space as `+`; the door is read by a server
      // that parses a query string, where `+` IS a space, so the two agree.
      return `${base}/oauth/${segment(provider)}/authorize/?${query.toString()}`;
    },
    ssoLogin: (orgSlug) => `${base}/sso/${segment(orgSlug)}/login/`,
    qrScan: (key) => `${base}/qr/${segment(key)}/scan/`,
    ssoSamlMetadata: (orgSlug) => `${base}/sso/${segment(orgSlug)}/saml/metadata/`,
  };
}

/**
 * `redirect_url` for magic-link / QR generation must be a **relative** path
 * starting with a single `/` (auth-sa.md §8/§15 — return-path validation).
 * Returns the resolved path to send, else `null`.
 */
export function validRedirectUrl(raw: string): string | null {
  return relativeReturnPath(raw);
}

/**
 * auth-sa.md §19.2 `safeNextPath`: accept a relative path or a same-origin
 * absolute URL, resolved and reduced to `pathname+search+hash` with a single
 * leading `/`. Anything else returns `null`, as does everything where no origin
 * is known (no `window` and no `origin`); callers fall back to a safe default
 * (e.g. `/app`). Navigate to the returned path, not to `raw`.
 */
export function safeNextPath(
  raw: string | null | undefined,
  origin?: string
): string | null {
  return safeReturnPath(raw, origin ?? pageOrigin());
}

/**
 * auth-sa.md §19.2 `safeScanRedirect`: accept only same-origin URLs whose path
 * starts with `/auth/api/v1/qr/` (the QR scan-flow continuation). Used for
 * `?redirect=` on `/sign-in`.
 */
export function safeScanRedirect(
  raw: string | null | undefined,
  origin?: string
): string | null {
  if (raw == null || raw.length === 0) return null;
  const selfOrigin = origin ?? pageOrigin();
  if (selfOrigin === undefined) return null;
  try {
    const url = new URL(raw, selfOrigin);
    if (url.origin !== selfOrigin) return null;
    if (!url.pathname.startsWith("/auth/api/v1/qr/")) return null;
    return url.toString();
  } catch {
    return null;
  }
}
