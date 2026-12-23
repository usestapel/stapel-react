/**
 * `@stapel/core/url` — one place that decides where a link leads.
 *
 * An address that arrives as data (a `?next=` parameter, a field of a server
 * answer, a card another module filled in) is resolved the way a browser
 * resolves it, then checked, and the RESOLVED value is what the caller uses.
 * Every function returns `null` for a value it does not accept; the caller
 * draws text, or goes to its own default page.
 *
 * No React, and nothing is read from `window` until {@link pageOrigin} is
 * called, so a server or a worker can import it.
 */

/** Schemes of a link that opens a web page. */
export const WEB_SCHEMES: readonly string[] = Object.freeze(["https:", "http:"]);

/** Schemes {@link safeHref} accepts unless the caller names its own. */
export const LINK_SCHEMES: readonly string[] = Object.freeze([
  "https:",
  "http:",
  "mailto:",
  "tel:",
]);

/** A single leading slash, as a URL parser reads it: it drops tabs and newlines. */
const RELATIVE_PATH = /^\/[\t\n\r]*(?![/\\\t\n\r])/;
/** What a URL parser trims in front: controls and the space. It trims the end itself. */
const LEADING_BLANK = /^[\0- ]+/;
/** An address with a host and no scheme (`//cdn.example/x`). */
const HOST_FIRST = /^[/\\]{2}/;
/** Any will do: a relative path does not name one. */
const ANY_ORIGIN = "https://origin.example";

/** The origin of the current page; `undefined` where there is no `window`. */
export function pageOrigin(): string | undefined {
  return typeof window !== "undefined" ? window.location.origin : undefined;
}

/**
 * The path to go to for `raw` on a page of `origin`: `pathname+search+hash`
 * with a single leading `/`. Accepts a relative path and an absolute address
 * of the same origin; anything else is `null`, and so is everything when
 * `origin` is `undefined`. The value is resolved before it is checked, so
 * navigate to the returned path, not to `raw`.
 */
export function safeReturnPath(
  raw: string | null | undefined,
  origin: string | undefined
): string | null {
  if (!raw || origin === undefined) return null;
  try {
    const url = new URL(raw, origin);
    const path = `${url.pathname}${url.search}${url.hash}`;
    return url.origin === origin && /^\/(?!\/)/.test(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * {@link safeReturnPath} for a value that has to be a relative path: it starts
 * with a single `/` and names no origin. Needs no origin, so it also works
 * where there is no page. A value that is not a string is `null`.
 */
export function relativeReturnPath(raw: string | null | undefined): string | null {
  return typeof raw === "string" && RELATIVE_PATH.test(raw)
    ? safeReturnPath(raw, ANY_ORIGIN)
    : null;
}

export interface SafeHrefOptions {
  /**
   * The accepted schemes, each with its colon (`"sms:"`), instead of
   * {@link LINK_SCHEMES}. A path of the own site has no scheme and is accepted
   * whatever the list says, unless `base` gives it one.
   */
  readonly schemes?: readonly string[];
  /**
   * The absolute address a relative value belongs to, when that is not the
   * page. With it every relative form resolves and the result is absolute.
   */
  readonly base?: string;
}

/**
 * The `href` for an address that came as data, or `null` when it is not a link
 * to draw: not a string, blank, not an address, a scheme outside `schemes`, or
 * one that carries a user name or password.
 *
 * Without `base` a path of the own site (`/l/5`) stays a path, and an address
 * with a host and no scheme is read as `https:`. A value with neither a scheme
 * nor a leading slash (`www.shop.example`, `inbox/2`) is `null`: nothing says
 * what it is relative to. Blanks around the value are trimmed first, as a URL
 * parser does.
 *
 * An accepted `https:` link can still lead to any site; the check is about the
 * form of the address, not who owns it.
 */
export function safeHref(raw: unknown, options: SafeHrefOptions = {}): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(LEADING_BLANK, "");
  if (value === "") return null;
  const { schemes = LINK_SCHEMES, base } = options;
  if (base === undefined) {
    const own = relativeReturnPath(value);
    if (own !== null) return own;
  }
  try {
    const url = new URL(value, base ?? (HOST_FIRST.test(value) ? ANY_ORIGIN : undefined));
    return schemes.includes(url.protocol) && url.username + url.password === ""
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Why an address needs no check; see {@link trustedUrl}. */
export type TrustedUrlReason =
  /** Assembled by this code from constants and encoded parts. */
  | "built-here"
  /** Made by `URL.createObjectURL`. */
  | "object-url"
  /** Passed in by the host application. */
  | "host-config";

/**
 * Returns `url` unchanged. It checks nothing: it states, where a reader and a
 * lint rule can see it, why this address does not go through {@link safeHref}.
 */
export function trustedUrl(url: string, reason: TrustedUrlReason): string {
  void reason;
  return url;
}
