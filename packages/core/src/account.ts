/**
 * Whose request it is. A client that knows the account names it with every
 * request, and the server refuses the ones it would have served as somebody else.
 */
import type { StapelClientOptions } from "./client.js";
import { within } from "./wait.js";

export const EXPECTED_ACCOUNT_HEADER = "X-Stapel-Expected-Account";
export const ACCOUNT_MISMATCH_CODE = "error.409.account_mismatch";

const merged = new Map<string, string>();

/** The id as the server knows it by now. */
export function currentId(id: string): string {
  let current = id;
  for (let next = merged.get(id); next !== undefined; next = merged.get(next)) current = next;
  return current;
}

/**
 * The server has merged the account `from` into `to`: one person, whose requests
 * under way go on as `to`. Call it on the server's word only.
 */
export function accountMerged(from: string, to: string): void {
  // `to` leads to `from` already, or is the same: nothing to say, and no circle.
  for (let id: string | undefined = to; id !== undefined; id = merged.get(id)) {
    if (id === from) return;
  }
  merged.set(from, to);
}

export const isSameAccount = (one: string, other: string): boolean =>
  currentId(one) === currentId(other);

export function readAccountId(owner: Pick<StapelClientOptions, "getAccountId"> | null): string | null {
  try {
    const id = owner?.getAccountId?.();
    return id === undefined || id === "" ? null : id;
  } catch {
    return null;
  }
}

type Page = { origin?: string; location?: Location; document?: Document };

/** The origin the browser compares with: that of a frame may not be its address's. */
function pageOrigin(): string | undefined {
  const page = globalThis as Page;
  return page.origin ?? page.location?.origin;
}

/** Without a page an address that is not absolute has a stand-in for its origin. */
function originOf(url: string): string {
  const page = globalThis as Page;
  return new URL(url, page.document?.baseURI ?? page.location?.href ?? "http://localhost").origin;
}

/** May the header go there? Another origin has to list it in its CORS answer. */
export function takesAccountHeader(
  url: string,
  accountHeader: StapelClientOptions["accountHeader"] = "same-origin"
): boolean {
  if (accountHeader !== "same-origin") return accountHeader === "always";
  const origin = pageOrigin();
  // A server and a native app have none.
  if (origin === undefined) return true;
  try {
    return originOf(url) === origin;
  } catch {
    return false;
  }
}

/** Does it go to the page's own origin, or to that of the client's base address? */
export function isOwnAddress(url: string, baseUrl: string): boolean {
  try {
    const origin = originOf(url);
    return origin === pageOrigin() || origin === originOf(baseUrl);
  } catch {
    return false;
  }
}

/** A renewal asks for whoever the cookies belong to. */
export const isRenewal = (url: string): boolean => /^[^?#]*\/token\/refresh\/?(?:[?#]|$)/.test(url);

const ASK_LIMIT_MS = 15_000;

type Ask = NonNullable<StapelClientOptions["onAccountMismatch"]>;
const asking = new WeakMap<Ask, Promise<string | null>>();

/** Who is signed in now: one question for all requests that wait for the answer. */
export async function askAccount(owner: { onAccountMismatch?: Ask | undefined } | null): Promise<string | null> {
  const ask = owner?.onAccountMismatch;
  if (ask === undefined) return null;
  const underWay = asking.get(ask);
  if (underWay) return underWay;
  const answer = within(ASK_LIMIT_MS, () => ask.call(owner), () => {
    throw new Error("onAccountMismatch did not answer");
  }).finally(() => asking.delete(ask));
  asking.set(ask, answer);
  return answer;
}

/**
 * The `user_id` claim of an access token, for comparison only: the signature is
 * not looked at. `undefined`: it says nothing.
 */
function tokenOwner(token: string): string | undefined {
  try {
    const payload = (token.split(".")[1] as string).replace(/-/g, "+").replace(/_/g, "/");
    const { user_id: owner } = JSON.parse(atob(payload)) as { user_id?: unknown };
    return typeof owner === "string" || typeof owner === "number" ? String(owner) : undefined;
  } catch {
    return undefined;
  }
}

/** `false` only when both tokens name somebody, and not the same one. */
export function mayBeSameOwner(one: string, other: string): boolean {
  const before = tokenOwner(one);
  const now = tokenOwner(other);
  return before === undefined || now === undefined || isSameAccount(before, now);
}
