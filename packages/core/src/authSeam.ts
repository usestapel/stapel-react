import { askAccount } from "./account.js";
import type { StapelClientOptions } from "./client.js";
import type { VerificationChallengeHandler } from "./verification.js";

/**
 * What an authenticating module (`@stapel/auth-react`) offers every other
 * pair's client: the same token, the same 401 refresh and the same step-up
 * handler its own client uses.
 *
 * `createModuleRuntime` reads the seam at request time, so the order in which
 * a host builds its runtimes does not matter. A refresh-only client must be
 * built with `createStapelClient` directly: it may not re-enter the seam.
 */
export interface AuthSeam {
  /** `null` in cookie mode: nothing to attach. */
  readonly getToken: () => string | null | Promise<string | null>;
  /** The `onAuthRefresh` contract of `StapelClientOptions`. */
  readonly onAuthRefresh: () => Promise<string | null | undefined>;
  readonly onVerificationChallenge?: VerificationChallengeHandler;
  /** The `getAccountId` contract of `StapelClientOptions`. */
  readonly getAccountId?: () => string | null;
  /** The `onAccountMismatch` contract of `StapelClientOptions`. */
  readonly onAccountMismatch?: () => Promise<string | null>;
}

let activeSeam: AuthSeam | null = null;

/** The last registration wins; `null` removes it (tests, teardown). */
export function registerAuthSeam(seam: AuthSeam | null): void {
  activeSeam = seam;
}

export function getAuthSeam(): AuthSeam | null {
  return activeSeam;
}

/** Client options that follow whatever seam is registered when a request runs. */
export const authSeamOptions: Pick<
  StapelClientOptions,
  | "getToken"
  | "onAuthRefresh"
  | "onVerificationChallenge"
  | "getAccountId"
  | "onAccountMismatch"
> = {
  getToken: () => getAuthSeam()?.getToken() ?? null,
  onAuthRefresh: async () => (await getAuthSeam()?.onAuthRefresh()) ?? null,
  onVerificationChallenge: async (challenge) =>
    (await getAuthSeam()?.onVerificationChallenge?.(challenge)) ?? {
      retry: false,
    },
  getAccountId: () => getAuthSeam()?.getAccountId?.() ?? null,
  onAccountMismatch: () => askAccount(getAuthSeam()),
};
