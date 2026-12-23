/**
 * The one check on the addresses checkout and the customer portal answer with:
 * everything downstream (the mutation, the headless bags, the default skin)
 * reads the resolved web address, or `null`.
 */
import { StapelApiError } from "@stapel/core";
import { WEB_SCHEMES, safeHref } from "@stapel/core/url";

/**
 * The answer `T` with the address in `K` checked: a web address or `null`. The
 * other fields are optional, because an answer can arrive without a body.
 */
export type WebAnswer<T, K extends keyof T> = Partial<Omit<T, K>> &
  Readonly<Record<K, string | null>>;

/**
 * `answer` with `field` resolved, or `null` when it is not a web address. The
 * request has succeeded either way, so nothing here makes it run again.
 */
export function webAnswer<T, K extends keyof T>(
  answer: T | null | undefined,
  field: K
): WebAnswer<T, K> {
  return {
    ...answer,
    [field]: safeHref(answer?.[field], { schemes: WEB_SCHEMES }),
  } as WebAnswer<T, K>;
}

/** One instance, so a bag's `error` keeps its identity between renders. */
const NO_ADDRESS = /* @__PURE__ */ new StapelApiError({
  code: "stapel.error.unknown",
  message: "The answer carries no web address",
  // No status is quoted beside the message: the request itself did not fail.
  status: 0,
});

/**
 * The failure to show for a checked address: an error for an answer without
 * one (`null`), nothing before an answer (`undefined`) or with one.
 */
export function addressError(
  url: string | null | undefined
): StapelApiError | null {
  return url === null ? NO_ADDRESS : null;
}
