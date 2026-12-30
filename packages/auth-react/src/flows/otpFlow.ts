import type { Analytics } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type {
  AuthResponse,
  FirstLoginRequires,
  OtpChannel,
  SignupAttribution,
  StapelUser,
} from "../api/types.js";
import { isFirstLoginChallenge, isTotpChallenge } from "../api/types.js";
import type { TotpProof } from "./passwordLoginFlow.js";
import { createFlowMachine, errorCodePredicate } from "@stapel/core";
import type { FlowMachine } from "@stapel/core";
import { asciiDigits } from "../model/asciiDigits.js";
import { AUTH_FLOWS } from "./generated/flows.gen.js";
import { toFlowError } from "./errors.js";
import type { FlowError } from "./errors.js";
import { sameCode, sentCode } from "./codeLength.js";
import type { SentCode } from "./codeLength.js";
import type { SessionAccount } from "../model/session.js";
import { signInCall, toSignInError } from "./signInCall.js";

/**
 * Email / Phone OTP passwordless login (auth-sa.md §1–2). One machine serves
 * both channels — the only difference is the endpoint, carried in `channel`.
 *
 * Steps:
 *  - `idle`         → nothing requested yet
 *  - `requesting`   → POST /<channel>/request/ in flight
 *  - `codeSent`     → human-wait: enter the code (or resend)
 *  - `verifying`    → POST /<channel>/verify/ in flight
 *  - `authenticated`→ terminal success (AuthResponse)
 *  - `requestError` → request failed; retry
 *  - `codeError`    → wrong/expired code; human-wait, retry or resend
 *  - `locked`       → 423 lockout with `retry_after_minutes`
 *  - `alreadySignedIn` → either call was answered 409: the browser is signed
 *    in to an account. Human-wait: go on as it, or sign out. An account the
 *    page does not know is read from `me/`, for its name only
 *  - `continued`    → terminal success without a new session: the person goes
 *    on as the account that is signed in
 *
 * A verify answer is the login union, not always a session: an account with
 * TOTP enabled gets `TOTP_REQUIRED` (step-up, parks in `totpRequired` until
 * `submitTotp`), and an org-provisioned account with a first-login policy
 * gets `FIRST_LOGIN_REQUIRED` (parks in `passwordChangeRequired` /
 * `mfaEnrollRequired`). The TOTP steps and their 423 → `totpLocked` rule
 * mirror `passwordLoginFlow`.
 */
export type OtpState =
  | {
      readonly step: "idle";
      /** What was entered before a sign-out, to start from. */
      readonly value?: string;
    }
  | { readonly step: "requesting"; readonly channel: OtpChannel; readonly value: string }
  | (SentCode & {
      readonly step: "codeSent";
      readonly channel: OtpChannel;
      readonly value: string;
      readonly target: string;
      /** Seconds the SERVER says to wait before resending. Carried through
       *  because the skin used to count down its own hardcoded 30 while
       *  the backend's `OTP_RESEND_COOLDOWN` was a setting — two copies of
       *  one truth, and the UI's copy is the one users obey. Undefined
       *  when a backend predates the field. */
      readonly resendAfter?: number;
    })
  | (SentCode & { readonly step: "verifying"; readonly channel: OtpChannel; readonly value: string; readonly target: string })
  | { readonly step: "authenticated"; readonly result: AuthResponse }
  | {
      readonly step: "requestError";
      readonly channel: OtpChannel;
      readonly value: string;
      readonly error: FlowError;
    }
  | (SentCode & {
      readonly step: "codeError";
      readonly channel: OtpChannel;
      readonly value: string;
      readonly target: string;
      readonly error: FlowError;
    })
  | {
      readonly step: "locked";
      readonly channel: OtpChannel;
      readonly value: string;
      readonly error: FlowError;
    }
  | {
      readonly step: "alreadySignedIn";
      readonly channel: OtpChannel;
      readonly value: string;
      /** The account: the session's, else `me/`'s; `null` without either. */
      readonly user: StapelUser | null;
      /**
       * `true`: the account is not shown to have the contact that was entered:
       * another one, none of that channel, the same one unverified, or `user` is
       * `null`. Say so, and do not put the focus on "Continue".
       */
      readonly mismatch?: boolean;
      /** The action in flight. */
      readonly pending?: "continue" | "signOut";
    }
  | { readonly step: "continued" }
  | {
      readonly step: "totpRequired";
      readonly challengeToken: string;
      readonly expiresIn: number;
    }
  | { readonly step: "verifyingTotp"; readonly challengeToken: string; readonly expiresIn: number }
  | {
      readonly step: "totpError";
      readonly challengeToken: string;
      readonly expiresIn: number;
      readonly error: FlowError;
    }
  | { readonly step: "totpLocked"; readonly error: FlowError }
  | {
      readonly step: "passwordChangeRequired";
      readonly requires: FirstLoginRequires;
      readonly challengeToken: string;
      readonly expiresIn: number;
    }
  | {
      readonly step: "mfaEnrollRequired";
      readonly requires: FirstLoginRequires;
      readonly challengeToken: string;
      readonly expiresIn: number;
    };

export interface OtpFlow {
  readonly machine: FlowMachine<OtpState>;
  /** Request a code for the identifier. `captchaToken` when the backend needs it. */
  requestCode(channel: OtpChannel, value: string, captchaToken?: string): Promise<void>;
  /** Resend the code for the current identifier (respect the 30 s rate limit). */
  resend(captchaToken?: string): Promise<void>;
  /** Verify the entered code. */
  submitCode(code: string): Promise<void>;
  /** Answer the TOTP step-up challenge (`totpRequired` / `totpError` only). */
  submitTotp(proof: TotpProof): Promise<void>;
  /**
   * Go on as the account that is signed in (`alreadySignedIn` only). One that
   * `state.user` does not name yet is put there instead, to be confirmed.
   */
  continueSignedIn(): Promise<void>;
  /** Sign out, then back to the form with its value (`alreadySignedIn` only). */
  signOut(): Promise<void>;
  /** Return to `idle`. */
  reset(): void;
}

/** The session a sign-in may find in the browser. */
export interface OtpFlowSession {
  /** The account signed in here as far as this page knows; a guest is `null`. */
  readonly user: () => StapelUser | null;
  /** The person goes on as this account: take the sign-in's success path. */
  readonly goOn: (user: StapelUser) => void;
  /** The package's sign-out (`session.logout()`). */
  readonly signOut: () => Promise<void>;
}

export interface OtpFlowDeps {
  readonly api: AuthApi;
  readonly analytics?: Analytics | null;
  /** Called with the session-bearing response on success (token persistence). */
  readonly onAuthenticated?: (result: AuthResponse) => void;
  /**
   * Whose session is there now (`session.getAccount`). A guest's account is kept
   * by the sign-in. Default: nobody's.
   */
  readonly account?: () => SessionAccount;
  /**
   * Enables `alreadySignedIn`. Absent, that answer is an ordinary error of the
   * step it was given to.
   */
  readonly session?: OtpFlowSession;
  /**
   * WHERE THIS SIGN-UP CAME FROM — carried on the verify call, which is the
   * request that registers an account on this channel (the request half only
   * sends a code). See {@link SignupAttribution}: it is captured on the
   * host's landing page long before this flow is mounted, so nothing in here
   * can produce it and nothing in here interprets it — the object is
   * forwarded verbatim and dropped on a login by the server.
   *
   * A function rather than only a value, because the capture may still be
   * landing when the flow is CREATED and is certainly settled by the time a
   * code is submitted: read at the moment of the call, never at mount.
   */
  readonly attribution?:
    | SignupAttribution
    | (() => SignupAttribution | undefined);
}

const LOCKED_STATUS = 423;

/**
 * A sign-in call over a live session. The server gives it before it looks at
 * the contact, so it says nothing about whose contact that is.
 */
const isAlreadySignedIn: (error: unknown) => boolean = errorCodePredicate(
  "error.409.already_signed_in"
);

/** Whether two spellings are of one contact. */
export function sameContact(channel: OtpChannel, own: string | null | undefined, entered: string): boolean {
  const plain = (contact: string): string =>
    channel === "email" ? contact.trim().toLowerCase() : asciiDigits(contact).replace(/\D/g, "");
  return !!own && plain(own) === plain(entered);
}

/** The signed-in step for `user`, compared with the contact that was entered. */
function signedInAs(channel: OtpChannel, value: string, user: StapelUser | null): OtpState {
  // Proving a contact that this account has not verified may open another one.
  const verified = user?.[`is_${channel}_verified`] === true;
  const mismatch = value.trim() !== "" && !(verified && sameContact(channel, user[channel], value));
  return { step: "alreadySignedIn", channel, value, user, mismatch };
}

export function createOtpFlow(deps: OtpFlowDeps): OtpFlow {
  const machine = createFlowMachine<OtpState>({
    // Email/phone OTP IS the `auth.passwordless_login` flow in flows.json —
    // bind to the canonical id (analytics funnel = the documented flow). The
    // phone channel reuses the same machine (only the endpoint differs).
    id: AUTH_FLOWS["auth.passwordless_login"].id,
    initial: { step: "idle" },
    analytics: deps.analytics ?? null,
  });

  function alreadySignedIn(error: unknown, channel: OtpChannel, value: string): OtpState | null {
    if (deps.session === undefined || !isAlreadySignedIn(error)) return null;
    return signedInAs(channel, value, deps.session.user());
  }

  /** The refusal names nobody, so an unknown account is read for its name. */
  async function nameAccount(): Promise<void> {
    const shown = machine.getState();
    if (shown.step !== "alreadySignedIn" || shown.user !== null) return;
    const user = await deps.api.me().catch(() => null);
    // An action taken meanwhile goes on with its own state.
    if (user && !user.is_anonymous && machine.getState() === shown)
      machine.to(signedInAs(shown.channel, shown.value, user));
  }

  async function requestCode(
    channel: OtpChannel,
    value: string,
    captchaToken?: string
  ): Promise<void> {
    await machine.run(
      { step: "requesting", channel, value },
      () => signInCall(deps.account, (o) => deps.api.otpRequest(channel, value, captchaToken, o)),
      {
        resolve: (r): OtpState => ({
          step: "codeSent",
          channel,
          value,
          target: r.target,
          ...sentCode(r),
          // Read defensively rather than by the client's response type:
          // the generated type for this endpoint does not carry the field
          // even though the OpenAPI schema does, so a strict cast would
          // be a lie in the other direction.
          ...(() => {
            const sent = (r as unknown as { resend_cooldown_seconds?: unknown })
              .resend_cooldown_seconds;
            return typeof sent === "number" ? { resendAfter: sent } : {};
          })(),
        }),
        reject: (error): OtpState => {
          const signedIn = alreadySignedIn(error, channel, value);
          if (signedIn) return signedIn;
          const flowError = toFlowError(error);
          if (flowError.status === LOCKED_STATUS) {
            return { step: "locked", channel, value, error: flowError };
          }
          return { step: "requestError", channel, value, error: flowError };
        },
      }
    );
    await nameAccount();
  }

  function currentIdentifier(): { channel: OtpChannel; value: string } | null {
    const s = machine.getState();
    if (
      s.step === "codeSent" ||
      s.step === "verifying" ||
      s.step === "codeError" ||
      s.step === "requestError" ||
      s.step === "requesting"
    ) {
      return { channel: s.channel, value: s.value };
    }
    return null;
  }

  async function resend(captchaToken?: string): Promise<void> {
    const id = currentIdentifier();
    if (id === null) return;
    await requestCode(id.channel, id.value, captchaToken);
  }

  async function submitCode(code: string): Promise<void> {
    const s = machine.getState();
    if (s.step !== "codeSent" && s.step !== "codeError") return;
    const { channel, value, target } = s;
    await machine.run(
      { step: "verifying", channel, value, target, ...sameCode(s) },
      () => {
        const attribution =
          typeof deps.attribution === "function"
            ? deps.attribution()
            : deps.attribution;
        return signInCall(deps.account, (o) =>
          deps.api.otpVerify(channel, value, code, attribution === undefined ? o : { ...o, attribution })
        );
      },
      {
        resolve: (r): OtpState => {
          if (isTotpChallenge(r)) {
            return {
              step: "totpRequired",
              challengeToken: r.challenge_token,
              expiresIn: r.expires_in,
            };
          }
          if (isFirstLoginChallenge(r)) {
            return {
              step:
                r.requires === "password_change"
                  ? "passwordChangeRequired"
                  : "mfaEnrollRequired",
              requires: r.requires,
              challengeToken: r.challenge_token,
              expiresIn: r.expires_in,
            };
          }
          deps.onAuthenticated?.(r);
          return { step: "authenticated", result: r };
        },
        reject: (error): OtpState => {
          const signedIn = alreadySignedIn(error, channel, value);
          if (signedIn) return signedIn;
          const flowError = toSignInError(error);
          if (flowError.status === LOCKED_STATUS) {
            return { step: "locked", channel, value, error: flowError };
          }
          return { step: "codeError", channel, value, target, ...sameCode(s), error: flowError };
        },
      }
    );
    await nameAccount();
  }

  async function submitTotp(proof: TotpProof): Promise<void> {
    const s = machine.getState();
    if (s.step !== "totpRequired" && s.step !== "totpError") return;
    const { challengeToken, expiresIn } = s;
    await machine.run(
      { step: "verifyingTotp", challengeToken, expiresIn },
      () => deps.api.totpChallengeVerify(challengeToken, proof),
      {
        resolve: (result): OtpState => {
          deps.onAuthenticated?.(result);
          return { step: "authenticated", result };
        },
        reject: (error): OtpState => {
          const flowError = toSignInError(error);
          // A 423 here invalidates the challenge: a fresh code is needed.
          if (flowError.status === LOCKED_STATUS) {
            return { step: "totpLocked", error: flowError };
          }
          return { step: "totpError", challengeToken, expiresIn, error: flowError };
        },
      }
    );
  }

  /**
   * The server is asked who it is, also when the session holds an account: with
   * shared cookies another tab may have signed in as somebody else since.
   */
  async function continueSignedIn(): Promise<void> {
    const s = machine.getState();
    const { session } = deps;
    if (s.step !== "alreadySignedIn" || s.pending || session === undefined) return;
    const { channel, value } = s;
    await machine.run(
      { ...s, pending: "continue" },
      () => deps.api.me(),
      {
        resolve: (user): OtpState => {
          // The session ended meanwhile, so there is nobody to go on as.
          if (user.is_anonymous) return { step: "idle", value };
          // Not the account on screen, or none was named there: shown first.
          if (!s.user || s.user.id !== user.id) return signedInAs(channel, value, user);
          session.goOn(user);
          return { step: "continued" };
        },
        reject: (error): OtpState => ({
          step: "requestError",
          channel,
          value,
          error: toFlowError(error),
        }),
      }
    );
  }

  async function signOut(): Promise<void> {
    const s = machine.getState();
    const { session } = deps;
    if (s.step !== "alreadySignedIn" || s.pending || session === undefined) return;
    const { channel, value } = s;
    await machine.run({ ...s, pending: "signOut" }, () => session.signOut(), {
      resolve: (): OtpState => ({ step: "idle", value }),
      reject: (error): OtpState => ({
        step: "requestError",
        channel,
        value,
        error: toFlowError(error),
      }),
    });
  }

  function reset(): void {
    machine.to({ step: "idle" });
  }

  return {
    machine,
    requestCode,
    resend,
    submitCode,
    submitTotp,
    continueSignedIn,
    signOut,
    reset,
  };
}
