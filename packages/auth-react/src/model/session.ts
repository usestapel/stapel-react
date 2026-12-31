import { createSessionManager, errorCodePredicate, REFRESH_UNAVAILABLE, StapelApiError } from "@stapel/core";
import type {
  PersistStorage,
  RefreshOutcome,
  SessionLostReason,
  SessionManager,
  SessionStatus,
} from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import { knownCredentials, takeReportFromUrl } from "../api/urls.js";
import type { SignInReport } from "../api/urls.js";
import { RELEASE_REPORT } from "./sessionMembers.js";
import {
  endByCookies,
  endSession,
  forgetSignIns,
  holdSignIns,
  onNamed,
  runningSignOut,
  signInAnswered,
  signInsUnderWay,
  within,
} from "./signOut.js";
import type { SignOutAnswer } from "./signOut.js";
import {
  RENEWAL_LIVES_MS,
  SIGN_OUT_KEY,
  askEnded,
  createSignOutNotes,
  idOf,
  isOf,
  refused,
  repeatSignOut,
  sessionOf,
  signInBegun,
  stateOf,
  verdictOn,
} from "./signOutNote.js";
import type { CheckResult, CurrentSession, SignOutNote } from "./signOutNote.js";
import { signUpStep } from "./signUpStep.js";
import type { AuthResponse, AuthTokens, StapelUser } from "../api/types.js";

/**
 * Why a session teardown fired (auth-sa.md §13, §19.3):
 *  - `revoked`  — refresh token replayed/blacklisted (`error.401.refresh_revoked`);
 *    a stolen-token signal, hard logout.
 *  - `expired`  — the refresh was answered with any other 401 or a 403, or
 *    `me/` refused the new pair.
 *  - `logout`   — explicit user logout.
 */
export type TeardownReason = "revoked" | "expired" | "logout";

/**
 * INVARIANT (owner incident, 2026-07-20 — a client fleet's migrators, composing
 * with the bearer-mode `bootstrapProbe` fix in 3747681): `status ===
 * "authenticated"` is UNREACHABLE while `user === null`. `status` is not an
 * independently settable field — every mutator below derives it from
 * `user`/`tokens` via `computeStatus()`, so `{ status: "authenticated", user:
 * null }` cannot be constructed through this module's public surface. A
 * consumer that gates on BOTH (e.g. a `ProtectedRoute` redirecting on
 * `!isAuthenticated || !user`) can rely on them never disagreeing.
 */
export interface AuthSessionState {
  readonly user: StapelUser | null;
  readonly tokens: AuthTokens | null;
  readonly status: "anonymous" | "authenticated";
  /**
   * `true` from the response (or OAuth redirect) that reported the contact
   * just proven as removed from another account, until it is dismissed.
   */
  readonly contactReleased?: boolean;
  /**
   * The documented kinds in `credentials_removed` of the response (or redirect)
   * that carried it, until it is dismissed. Never empty.
   */
  readonly credentialsRemoved?: readonly string[];
  /**
   * The start of the page did not find out who is signed in, or the account is
   * refused. Absent once somebody is signed in or the server says nobody is.
   * `restore()` asks again.
   */
  readonly startProblem?: SessionStartProblem;
  /**
   * Nobody is signed in here, and the server has not confirmed the end of the
   * session that was. Goes with its answer, or with the next sign-in.
   */
  readonly signOut?: SignOutState;
}

/**
 * `no_answer`: `retrySignOut()` asks again. `incomplete`: the server ended the
 * session in part and nothing is left here to repeat it with; `dismissSignOut()`.
 * `refused`: the server will not do it, nothing is repeated; `dismissSignOut()`.
 * `unknown`: it cannot be told whether the session that is there is the one signed out
 * of; the person decides, `finishSignOut()` or `staySignedIn()`.
 */
export interface SignOutState {
  readonly reason: "no_answer" | "incomplete" | "refused" | "unknown";
  /** A repeat is on its way. */
  readonly retrying?: boolean;
}

/** A host's own `logout(): Promise<void>` says nothing. */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- `Promise<void>` of a host's object is to stay assignable
export type SignOutOutcome = SignOutResult | void;

/** What `logout()` came to. This page is signed out either way. */
export type SignOutResult =
  | { readonly confirmed: true }
  | { readonly confirmed: false; readonly reason: SignOutState["reason"] };

/**
 * `no_answer`: nobody is known to be signed in or out, a sign-in form would be a
 * guess. `refused`: the server knows the account and does not let it in; `error`
 * carries its words.
 */
export type SessionStartProblem =
  | { readonly reason: "no_answer" }
  | { readonly reason: "refused"; readonly error: StapelApiError };

/** The account signed in, if this page knows one; a guest is not an account. */
export function signedInUser(state: AuthSessionState): StapelUser | null {
  return state.status === "authenticated" && state.user?.is_anonymous !== true ? state.user : null;
}

type ReleasedNotice = "shown" | "dismissed";

/** What `persist()` writes. */
interface PersistedSession {
  readonly user: StapelUser | null;
  readonly tokens: AuthTokens | null;
  readonly releasedNotice?: ReleasedNotice;
  /** Empty: dismissed. */
  readonly removedCredentials?: readonly string[];
  /** The server's time, in ms, at which the session was last known to be there. */
  readonly seen?: number;
  /** This device's clock then. */
  readonly seenAt?: number | undefined;
}

/**
 * Whose session is there when a sign-in starts. `"unknown"`: the session is still
 * being looked for, or the look at the start of the page got no answer.
 */
export type SessionAccount = "none" | "unknown" | "guest" | "member";

export interface AuthSession {
  getState(): AuthSessionState;
  subscribe(listener: () => void): () => void;
  /** Whose session this is; `"none"` only once that is known. */
  getAccount(): SessionAccount;
  /** For `createStapelClient({ getToken })`. Header mode only; cookie mode → null. */
  getAccessToken(): string | null;
  /** For `createStapelClient({ onAuthRefresh })`. Delegates to the core `SessionManager`. */
  onAuthRefresh(): Promise<string | null>;
  /** Commit a session from any AuthResponse (login/register/merge/modify). */
  adopt(response: AuthResponse): void;
  /** The released-contact notice was read: clears `contactReleased` for good. */
  dismissContactReleased(): void;
  /** The removed credentials were read: clears `credentialsRemoved` for good. */
  dismissCredentialsRemoved(): void;
  /**
   * Store a bare token pair (e.g. QR `login_request` fulfilment). Tokens
   * alone never carry a user (`AuthTokens`/`TokenPairResponse` is
   * access+refresh only) — if the session doesn't already know who's
   * signed in, this resolves that via `me()` (using the seam-free refresh
   * client, so it's safe to call from inside `doRefresh`) before settling
   * `"authenticated"`; see the `AuthSessionState` invariant doc above.
   *
   * Never throws; reports what it settled on. A REJECTED resolution (the
   * server answered 401/403) clears the tokens and settles unauthenticated
   * rather than leave a dangling, unconfirmed session — `null`. A resolution
   * that never reached the server at all (outage, 5xx, timeout) KEEPS the
   * tokens and reports `"unavailable"`, because an unreachable backend is not
   * evidence that a credential is dead (see core's `REFRESH_UNAVAILABLE`).
   */
  setTokens(tokens: AuthTokens): Promise<RefreshOutcome>;
  /**
   * Explicit logout: tears down locally at once, then ends the session on the
   * server. Resolves with what the first answer, or its absence, says about that;
   * never holds the screen.
   */
  logout(): Promise<SignOutOutcome>;
  /** Ask again for a sign-out that was not confirmed (`getState().signOut`). */
  retrySignOut?(): Promise<void>;
  /** The notice of an `incomplete` or a `refused` sign-out was read. */
  dismissSignOut?(): void;
  /** `unknown`: ends the session that is here. For a press of the person only. */
  finishSignOut?(): Promise<void>;
  /** `unknown`: nothing is ended, and the session that is here is taken up. */
  staySignedIn?(): Promise<void>;
  /**
   * A sign-in leaves this page, or is sent by the host's own code: an unconfirmed
   * sign-out is not repeated over it. Returns how to say that it was refused.
   */
  signInStarts?(): () => void;
  /** Load a persisted session (call once on mount). */
  restore(): Promise<void>;
  /**
   * The core session substrate this session is built on
   * (frontend-core-architecture-v2 §43.1) — single-flight refresh, the
   * three-state status (`getSessionManager().getStatus()` also distinguishes
   * `"anonymous"` guest sessions via `is_anonymous` on the adopted user,
   * where this session's OWN two-value `status` field collapses both into
   * `"authenticated"` for backward compatibility), the typed events, the
   * logout-hook registry, and the per-session encryption key
   * `createRepository` uses. Most callers never need this directly — it
   * exists so other modules (repositories, other `@stapel/*-react` pairs)
   * can register their own logout hooks / read status without depending on
   * auth-react.
   */
  getSessionManager(): SessionManager;
}

export interface AuthSessionOptions {
  /** Lazy to break the client↔session wiring cycle (see README). */
  readonly api: AuthApi | (() => AuthApi);
  /**
   * API bound to a client WITHOUT the `onAuthRefresh` seam, used ONLY for
   * the token-refresh call itself. Breaks the refresh call's own 401 from
   * recursively re-entering the core `SessionManager`'s single-flight window
   * (frontend-core-architecture-v2 §43.1 — see `src/session.ts`'s doc
   * comment in `@stapel/core` for why this can't be a runtime guard).
   * Default: same as `api` — fine for tests with one mock api; hosts built
   * via `createAuthRuntime` always get a dedicated one.
   */
  readonly refreshApi?: AuthApi | (() => AuthApi);
  /**
   * API bound to a client that sends no cookies, for a sign-out that may run
   * beside the next session: a repeat, or the pair of a late renewal. Default:
   * same as `api`.
   */
  readonly signOutRepeatApi?: AuthApi;
  /**
   * The server's clock, where it is known; tells a newer session from the one signed
   * out. `any`: also by an answer that may come from a cache, so it may be early or late.
   */
  readonly serverTime?: (any?: boolean) => number | undefined;
  /** How far, in ms, that clock was ahead of the device's at the latest answer. */
  readonly serverAhead?: () => number | undefined;
  /** Persist backend. Default: core's IndexedDB→localStorage→memory. */
  readonly storage?: PersistStorage;
  /** Persist key. Default `"stapel-auth:session"`. */
  readonly persistKey?: string;
  /**
   * `localStorage` key of the note of an unconfirmed sign-out, the same in all
   * applications of the origin that share a session. Default `"stapel.sign-out"`.
   * One with a session of its own there needs another.
   */
  readonly signOutKey?: string;
  /**
   * Cookie mode: the backend sets httponly JWT cookies, so no bearer token is
   * attached and refresh uses `POST /token/refresh/` without a body (cookie, `credentials:
   * "include"` on the client — see `createAuthRuntime`). `getAccessToken`
   * returns null.
   *
   * **Default `true`** (owner canon, 2026-07-17 incident write-up):
   * cookie mode is the right default for a web app — the backend already
   * issues httponly JWT cookies, and header/bearer mode is a NATIVE/mobile
   * concern (no cookie jar shared with a webview, so the token has to live
   * in app storage instead). A web host that actually wants header mode
   * opts in explicitly with `cookieMode: false`.
   *
   * This used to default `false`. The flip matters beyond preference: with
   * bearer assumed, `doRefresh`'s "no local refresh token → give up
   * immediately" early-out (correct FOR bearer mode, where a token really is
   * the only way to refresh) also fired for cookie-mode backends that were
   * simply never told they were in cookie mode — killing the exact bootstrap
   * window a `session_share` QR scan depends on (fresh httponly cookies set
   * by a plain HTTP redirect, no local token, no persisted user; only an
   * actual refresh ATTEMPT over the cookie can discover them).
   */
  readonly cookieMode?: boolean;
  /**
   * Gates the cold-`restore()` refresh probe (see `bootstrapProbe()` below)
   * — consumer-reported gap (a client fleet's migrators, 2026-07-19): a
   * `session_share` QR scan mints fresh httponly JWT cookies via a plain
   * HTTP redirect entirely outside this runtime, so a bearer-mode host
   * (`cookieMode: false`) landing on ANY other page afterwards had no local
   * token, never attempted the refresh call, and silently settled
   * anonymous despite a valid server-side session — with no signal that
   * coverage had been dropped.
   *
   * - `"auto"` (**default**): probe when the non-httponly hint cookie
   *   `stapel_auth_hint` is present (a plain `document.cookie` check,
   *   SSR-safe: `false` when there is no `document`) — in EITHER mode.
   *   `stapel-auth` sets this cookie alongside every httponly refresh
   *   cookie it mints (QR session-share, magic link, SSO, OAuth callback)
   *   specifically so a host can tell "a cookie session might exist" from
   *   "there was never one" without paying a network round trip on every
   *   cold load.
   * - `"always"`: probe unconditionally, even with no hint cookie — for
   *   backends that don't set the hint.
   * - `"off"`: never probe. Logs a ONE-TIME `console.warn` so this gap
   *   can't silently recur the way it did before the hint cookie existed —
   *   a host that deliberately wants no probe should still know
   *   cookie-minted sessions (QR/magic-link/SSO) will never be discovered.
   *
   * Cookie mode used to ignore all three values and probe unconditionally.
   * It no longer does (2026-08-30, southgate.test multibrand wave): a public
   * storefront is anonymous for 80–95% of its traffic, and the probe was
   * spending two 401s of every one of those visits — plus every crawl —
   * looking for a session that the hint cookie already said was not there.
   * A signed-in visitor is unaffected: the mint that gave them their
   * httponly cookies set the hint alongside them.
   */
  readonly bootstrapProbe?: "auto" | "always" | "off";
  /** Notified after a teardown so the host can purge caches / redirect. */
  readonly onTeardown?: (reason: TeardownReason) => void;
  /**
   * Host policy for an involuntary session loss (frontend-core-architecture-v2
   * §43.1): redirect to the login form, or trigger an anonymous auto-login
   * when the guest axis is enabled. Resolve the CHOICE from your own
   * discovery/manifest config — not hardcoded here. Runs in addition to
   * `onTeardown` (which fires for every teardown, including explicit
   * logout; this only fires for an involuntary loss).
   */
  readonly onSessionLost?: (reason: SessionLostReason) => void | Promise<void>;
  /**
   * How long a refresh marker left by the PREVIOUS document counts as "a
   * rotation is still in flight" — core's cross-document handoff guard. This
   * pair builds the core manager, so a host that measured its own refresh
   * latency had no way to raise the ceiling: the option existed on
   * `createSessionManager` and stopped at this constructor. Absent, core's
   * {@link https://npmjs.com/@stapel/core `REFRESH_HANDOFF_WINDOW_MS`} (3 s)
   * still applies, unchanged.
   */
  readonly refreshHandoffWindowMs?: number;
  /**
   * A cheap synchronous read of whatever NON-httponly evidence the host has
   * that a session exists, handed to core's manager: consulted only after
   * waiting out a previous document's rotation, where "a session is already
   * there" is the difference between waiting and refreshing on top of someone
   * else's rotation. Same seam, same reason as above — it was reachable on
   * `createSessionManager` and nowhere from this pair.
   */
  readonly readSessionHint?: () => SessionStatus | null;
}

const REFRESH_REVOKED = "error.401.refresh_revoked";

/** The answers that know the account and refuse it: another sign-in changes nothing. */
const isRefusedAccount = errorCodePredicate(
  "error.401.account_disabled",
  "error.403.mfa_enrollment_required",
  "error.403.password_change_required"
);

/** How long `me/`, or the renewal a start looks for a session with, may take. */
const ANSWER_MS = 15_000;

/** How long a start waits for the storage. */
const STORAGE_READ_MS = 5_000;
/** How long a teardown waits for the stored session to go: less than for all hooks. */
const STORAGE_DELETE_MS = 4_000;
/** How long the sign-out request waits for the logout hooks. */
const LOGOUT_HOOKS_MS = 5_000;
/** How long `logout()` waits for the answer; a later one is still handled. */
const LOGOUT_ANSWER_MS = 10_000;
/** How long the page of the press has to finish it before another page does. */
const OTHERS_FINISH_MS = 30_000;
/** How long a renewal is out at a confirmed sign-out before the page says so. */
const RENEWAL_SHOWN_MS = 3_000;
/** A `Date` header has whole seconds: what it dates may be this much later. */
const DATE_STEP_MS = 1_000;
/** An answer is a present one if it agrees with the device's clock this far. */
const CLOCKS_AGREE_MS = 10_000;

const HINT_COOKIE_NAME = "stapel_auth_hint";

/**
 * Is this answer to the renewal request a verdict about the session? Only 401
 * and 403 are. Any other status, or no answer, keeps the session (see
 * `REFRESH_UNAVAILABLE`).
 */
function isRenewalVerdict(error: unknown): boolean {
  return error instanceof StapelApiError && (error.status === 401 || error.status === 403);
}

/**
 * Did `me/`, asked who a new token pair belongs to, say that it is nobody's? A
 * 401 does, and so do the refusals of the account. Anything else says nothing
 * about the credential: no answer, a 5xx, a proxy's page, a rate limit, a 403 or
 * 404 of something in between. The session survives those untouched.
 */
function isAuthVerdict(error: unknown): boolean {
  return error instanceof StapelApiError && (error.status === 401 || isRefusedAccount(error));
}

/** SSR-safe: `document` is undefined outside a browser — never a hint there. */
function hasAuthHintCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((c) => c.trim().startsWith(`${HINT_COOKIE_NAME}=`));
}

interface RefreshRun {
  probe: boolean;
  /**
   * Begun before there was a session: one that is there by its end is not what it asked
   * about, unless it went with that one's cookies.
   */
  cold: boolean;
  /** How many renewals had been taken over when it was sent. */
  after: number;
}

interface RenewalAsked {
  readonly id: string;
  readonly request: Promise<AuthTokens>;
  readonly turn: number;
  readonly since: number;
  /** Its answer came after the screen had given up: the next renewal reads it. */
  late?: boolean;
  /** A sign-out takes care of what it brings: the answer to the second `logout/`. */
  ending?: Promise<SignOutAnswer | undefined>;
}

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function createAuthSession(options: AuthSessionOptions): AuthSession {
  const persistKey = options.persistKey ?? "stapel-auth:session";
  const cookieMode = options.cookieMode ?? true;
  const bootstrapProbeMode = options.bootstrapProbe ?? "auto";
  let offDeclineWarned = false;
  const resolveApi = (): AuthApi =>
    typeof options.api === "function" ? options.api() : options.api;
  const resolveRefreshApi = (): AuthApi => {
    const refreshApi = options.refreshApi;
    if (refreshApi === undefined) return resolveApi();
    return typeof refreshApi === "function" ? refreshApi() : refreshApi;
  };

  /**
   * Whether `doRefresh`/`bootstrapProbe` should actually attempt the
   * network refresh call — see `AuthSessionOptions.bootstrapProbe`'s doc
   * for the full three-state contract.
   *
   * ONE rule for both modes (2026-08-30). Cookie mode used to be
   * unconditional, and on a public storefront that cost every anonymous
   * visitor — and every crawler — two 401s before the first paint, measured
   * live on southgate.test: a cold `restore()` fired `POST /token/refresh/` with
   * no cookie in the jar to refresh from. The hint cookie exists precisely
   * to tell "a session might exist" from "there was never one", and it is
   * set alongside every httponly mint regardless of which mode the frontend
   * runs in — so consulting it in cookie mode is not a new mechanism, it is
   * the mechanism finally being read where it matters most.
   *
   * Nothing about a LIVE 401 changes: `doRefresh`'s own early-out is still
   * bearer-only, so a cookie-mode request that meets a 401 mid-session
   * refreshes exactly as before, hint or no hint. This gates the cold
   * bootstrap SEARCH, which is the only place a "there is nothing to find"
   * answer was being paid for on every visit.
   */
  function shouldRunBootstrapProbe(): boolean {
    if (bootstrapProbeMode === "always") return true;
    if (bootstrapProbeMode === "off") {
      if (!offDeclineWarned) {
        offDeclineWarned = true;
        console.warn(
          `bootstrapProbe off/declined in ${cookieMode ? "cookie" : "bearer"} mode — cookie-minted sessions (QR/magic-link) will not be discovered`
        );
      }
      return false;
    }
    return hasAuthHintCookie(); // "auto"
  }

  let state: AuthSessionState = {
    user: null,
    tokens: null,
    status: "anonymous",
  };
  //: The renewal under way. `probe`: a SEARCH for a session began or joined it, not a
  //: check of one — so its failure must never be reported as a loss (see
  //: `settleRefreshFailure`), however long after the search it is answered.
  let run: RefreshRun | null = null;
  //: The one begun last, over or not.
  let latest: RefreshRun | null = null;
  //: How many renewals have been taken over.
  let renewals = 0;
  //: A search has asked for a renewal that has not begun yet.
  let searching = false;
  //: Nobody is signed in as far as this page knows, but the server never said
  //: so: a guest's cookies may still be there. Holds until it answers.
  let unanswered = false;
  //: What the search for a session at the start ran into.
  let startProblem: SessionStartProblem | undefined;
  //: How many sign-outs have started: what was asked before one is not stored after it.
  let signOuts = 0;
  //: Moves with every change of the session here: an answer asked for before one
  //: says nothing about the session after it, though the account be the same.
  let turn = 0;
  //: From a sign-out until the next session, however long the hooks or the answer
  //: take: nothing is renewed. A session is one adopted, restored, or marked on the
  //: manager by a host that signs people in itself.
  let signedOut = false;
  //: The manager was marked signed in since the last sign-out.
  let marked = false;
  //: The local teardown of a sign-out is under way.
  let tearingDown = false;
  //: The core's renewal waits for its answer; `overtake` lets go of it.
  let renewal: { overtake(): void } | null = null;
  //: The renewal request that has no answer yet, whoever still waits for it.
  let asked: RenewalAsked | null = null;
  //: The storage is being read by `restore()`.
  let restoring = false;
  //: The sign-out came before the stored session was read: it is the one to end.
  let endsStored = false;
  //: Its pair, once the logout hook has read it.
  let storedPair: AuthTokens | null = null;
  //: The released-contact notice, persisted with the session.
  let releasedNotice: ReleasedNotice | undefined;
  //: How many answers or redirects have reported one.
  let releaseReports = 0;
  //: What the sign-in removed, persisted with the session; empty: dismissed.
  let removedCredentials: readonly string[] | undefined;
  //: The page was opened by a redirect that reported either; raised once
  //: `restore()` finds the session.
  let reportInUrl: SignInReport | undefined;
  //: `PersistedSession.seen` of the session here.
  let seen: number | undefined;
  let seenAt: number | undefined;
  //: This page has stored one.
  let seenStored = false;
  //: These changes are stored one after another: each rewrites the stored session.
  let storing: Promise<void> = Promise.resolve();
  //: The sign-out that is not confirmed yet, across reloads and tabs.
  const notes = createSignOutNotes(options.signOutKey ?? SIGN_OUT_KEY, options.storage);
  //: The note this page lives by: nobody is signed in here because of it.
  let ownNote: string | null = null;
  //: What that note last said. A host may clear the storage, while it signs out or later:
  //: the page goes on by this one, and never stores it again.
  let kept: SignOutNote | null = null;
  //: This page itself has found it gone: nobody else can settle it any more.
  let alone = false;
  //: The outcome of a press on this page is not known yet: only this page tells it.
  let pressing = false;
  //: Bearer mode: the pair of that session, for as long as the page is there.
  let ownPair: AuthTokens | null = null;
  let signOut: SignOutState | undefined;
  let repeating: Promise<void> | null = null;
  //: The sign-out whose local teardown is under way, and the turn it is of.
  let leaving: { readonly turn: number; readonly result: Promise<SignOutResult> } | null = null;
  let checking: Promise<void> | null = null;
  //: Another page is at the sign-out: when this one says so, and when it takes over.
  let waits: ReturnType<typeof setTimeout>[] = [];
  //: The note whose `logout/` was answered 200 while a renewal was out.
  let endedId: string | undefined;
  //: When a sign-in was last begun on this page.
  let begunHere: number | undefined;
  //: The refused ones of this page, each with the one the note named before it.
  const refusedSignIns = new Map<number, number | undefined>();
  //: A refused request of the visitor waits to know whose session the cookies are of.
  let asksWhose = false;
  //: Cookie mode: the id of the session here, by the latest answer that is about it.
  //: The stored user's may be of an earlier one.
  let pageSid: string | undefined;
  const listeners = new Set<() => void>();

  function notify(): void {
    for (const listener of listeners) listener();
  }

  /**
   * The one place `status` is computed (`AuthSessionState`'s invariant doc
   * above) — DERIVED from `user`/`tokens`, never hand-set. `user === null`
   * is always `"anonymous"` regardless of mode. Bearer mode additionally
   * requires `tokens !== null` (the token pair IS the session — there is no
   * other channel); cookie mode does not (the httponly cookie carries the
   * session invisibly to this JS runtime — see `restore()`'s "optimistic
   * user cache" case, where a restored user legitimately has no in-memory
   * tokens at all).
   */
  function computeStatus(
    user: StapelUser | null,
    tokens: AuthTokens | null
  ): AuthSessionState["status"] {
    if (user === null) return "anonymous";
    if (!cookieMode && tokens === null) return "anonymous";
    return "authenticated";
  }

  function setState(
    next: { user: StapelUser | null; tokens: AuthTokens | null },
    reported?: SignInReport
  ): void {
    if (next.user !== null) {
      unanswered = false;
      startProblem = undefined;
    }
    // The notices belong to one account.
    if (state.user !== null && state.user.id !== next.user?.id) {
      releasedNotice = undefined;
      removedCredentials = undefined;
    }
    const status = computeStatus(next.user, next.tokens);
    // What is newly reported is said again, whatever was dismissed before.
    if (status === "authenticated") {
      for (const report of [reportInUrl, reported]) {
        if (report?.released) {
          releasedNotice = "shown";
          releaseReports += 1;
        }
        if (report?.credentials.length) removedCredentials = report.credentials;
      }
      reportInUrl = undefined;
    }
    state = {
      user: next.user,
      tokens: next.tokens,
      status,
      ...(releasedNotice === "shown" && status === "authenticated"
        ? { contactReleased: true, [RELEASE_REPORT]: releaseReports }
        : {}),
      ...(removedCredentials?.length && status === "authenticated"
        ? { credentialsRemoved: removedCredentials }
        : {}),
      ...(startProblem !== undefined ? { startProblem } : {}),
      ...(signOut !== undefined && next.user === null ? { signOut } : {}),
    };
    notify();
  }

  /** Only a search ends in one: a sign-in that fails says so where it was made. */
  function settleSearch(mine: RefreshRun | undefined, problem?: SessionStartProblem): void {
    if (!mine?.probe || (problem === undefined && startProblem === undefined)) return;
    startProblem = problem;
    setState(state);
  }

  function refusal(error: unknown): SessionStartProblem | undefined {
    return error instanceof StapelApiError && isRefusedAccount(error) ? { reason: "refused", error } : undefined;
  }

  function persist(): void {
    // Only persist when a storage backend is configured; otherwise the session
    // stays in memory for the page lifetime.
    const storage = options.storage;
    if (storage) {
      // Cookie mode: NEVER persist JWTs into JS-readable storage — the whole
      // point of HTTP-only cookies is that tokens are not stealable via XSS,
      // and mirroring them into IndexedDB/localStorage would reopen exactly
      // that hole. Only the user snapshot is persisted (optimistic user
      // cache); requests authenticate via cookies.
      void storage.set(persistKey, {
        user: state.user,
        tokens: cookieMode ? null : state.tokens,
        ...(releasedNotice !== undefined ? { releasedNotice } : {}),
        ...(removedCredentials !== undefined ? { removedCredentials } : {}),
        ...(seen !== undefined ? { seen, seenAt } : {}),
      });
      seenStored = seen !== undefined;
    }
  }

  /**
   * A refresh failure settles two very different ways depending on whether
   * the session was ever actually established (owner-diagnosed live
   * incident, 2026-07-17 — the "session expired" banner rendering on a cold
   * visit, or after an explicit logout, where no session ever existed to
   * lose): `sessionLost(reason)` — teardown + `onTeardown`/`onSessionLost`,
   * the host's "you were signed in, now you're not" banner policy — fires
   * ONLY if the session had left `"initializing"` BEFORE this refresh
   * attempt started (i.e. it was genuinely `authenticated`/`anonymous`).
   * Still `"initializing"` means there was never a confirmed session to
   * lose — settle quietly via `markUnauthenticated()`, no banner, no
   * `onTeardown` call. ONE piece of logic for every path that can call
   * `doRefresh` — the bootstrap probe on cold `restore()` and a live 401
   * retry both go through this same function (`sessionManager.refresh()`),
   * so there is nowhere left for the wrong banner to sneak back in from.
   *
   * `onTeardown(reason)` fires ONLY if `sessionManager.sessionLost()`
   * actually performed a teardown (owner-diagnosed live incident,
   * 2026-07-17, a client race): a request racing in with a 401 while an
   * explicit `logout()` is already tearing this session down gets a `false`
   * back (core's `SessionManager` guards `sessionLost()` off for the
   * duration of `logout()`) — calling `onTeardown('expired'|'revoked')`
   * anyway would fire a "session expired" banner alongside (or ahead of)
   * the logout's own `onTeardown('logout')`, on a session the user
   * deliberately ended.
   */
  async function settleRefreshFailure(reason: TeardownReason, mine?: RefreshRun): Promise<void> {
    if (mine?.probe || mine?.cold) {
      // A BOOTSTRAP probe came back negative — "we looked for a session and
      // found none", which is not the same fact as "the session you had just
      // ended". You cannot lose what you never had, so this settles quietly
      // and never runs a teardown.
      //
      // Owner-reported live incident, 2026-07-26 (the redirect strobe,
      // second and deeper cause): the client app keeps its OWN auth
      // context, which calls GET /me/ through the runtime client. With a
      // live access cookie and a dead refresh cookie — a state the server is
      // entitled to be in — /me answered 200 and the app marked the manager
      // authenticated, while this library's `restore()`, finding none of ITS
      // OWN persisted state, ran the probe. The probe's 401 then read as a
      // loss (status was no longer "initializing", because /me had won the
      // race moments earlier), tore the session down and fired the host's
      // hard redirect to /sign-in. Reload, /me 200 again, sign-in bounces to
      // /app, probe 401 again — 222 requests of it.
      //
      // The status check below cannot cover this on its own: it asks "was a
      // session established?", and by then one WAS — just not by us.
      if (sessionManager.getStatus() === "initializing") {
        sessionManager.markUnauthenticated();
      }
      return;
    }
    const wasEstablished = sessionManager.getStatus() !== "initializing";
    if (!wasEstablished) {
      sessionManager.markUnauthenticated();
      return;
    }
    const tornDown = await sessionManager.sessionLost(
      reason === "revoked" ? "revoked" : "expired"
    );
    keepNewcomer();
    if (tornDown) options.onTeardown?.(reason);
  }

  /**
   * The outcome of a renewal that another session, or a sign-out, overtook: nothing
   * was learnt about the session that is there by now, if one is.
   */
  function overtaken(): RefreshOutcome {
    return tearingDown || sessionManager.getStatus() === "unauthenticated"
      ? null
      : REFRESH_UNAVAILABLE;
  }

  /** The outcome of a renewal when a later one has begun or been taken over. */
  function renewedSince(mine: RefreshRun): RefreshOutcome {
    const status = sessionManager.getStatus();
    return mine.after !== renewals && (status === "authenticated" || status === "anonymous") ? status : overtaken();
  }

  async function refreshSession(mine: RefreshRun): Promise<RefreshOutcome> {
    // Signed out in another tab, whose word has not come through yet.
    void heedNote();
    if (signedOut) await askWhose();
    if (signedOut) return overtaken();
    // Together: a session may have been taken up during the wait.
    const startedIn = turn;
    mine.after = renewals;
    const refreshToken = state.tokens?.refresh ?? null;
    if (!cookieMode && refreshToken === null && !mine.probe && !shouldRunBootstrapProbe()) {
      // Bearer mode, nothing stored locally, and policy says don't bother
      // (see `AuthSessionOptions.bootstrapProbe`) — a stored refresh
      // token is normally the only way to have a session in bearer mode;
      // give up immediately without a network call.
      await settleRefreshFailure("expired", mine);
      return overtaken();
    }
    try {
      const request = renew();
      // A sign-out does not wait for the answer; it takes care of it (`endRenewed`).
      const answer = new Promise<AuthTokens | null>((resolve, reject) => {
        renewal = { overtake: () => resolve(null) };
        request.then(resolve, reject);
      });
      // A page that looks for a session is waiting to be shown.
      const looking = mine.probe || sessionManager.getStatus() === "initializing";
      const r = await (looking ? within(answer, ANSWER_MS) : answer);
      if (r === undefined) throw new Error("no answer to token/refresh/");
      if (r === null || startedIn !== turn || heedNote()) return overtaken();
      // A later one has brought a newer pair.
      if (mine.after !== renewals) return renewedSince(mine);
      // Bearer mode lives on the pair in the body; without one nothing was
      // renewed, and what is stored stays. In cookie mode the cookies are
      // the result and the tokens in the body are not used. `length` is
      // missing on anything but a string and throws on an absent token.
      if (!cookieMode && !(r.access.length && r.refresh.length)) throw new Error("no tokens");
      // `setTokens` (LAYER B) already resolved — or, on a failed
      // resolution, cleared — `state.user` and marked the core
      // `SessionManager` itself; it reports what it actually landed on
      // rather than this hardcoding `"authenticated"` (which used to
      // unconditionally override a guest's `markAnonymous()`, and would
      // now also override a failed user-resolution's
      // `markUnauthenticated()`, moments later). Its `"unavailable"` rides
      // straight through for the same reason it does below: a `me()` that
      // never reached the server is not a verdict either.
      return await commitTokens({ access: r.access, refresh: r.refresh }, mine);
    } catch (error) {
      // Whatever it says, it says it about a session that is not there.
      if (startedIn !== turn) return overtaken();
      // The later one decides.
      if (mine !== latest || mine.after !== renewals) return renewedSince(mine);
      if (!isRenewalVerdict(error)) {
        // The backend never rendered a verdict — it was unreachable, or it
        // answered something other than 401/403. The credential may well
        // still be good, so the session is left exactly as it is: no
        // teardown, no `onTeardown`, no host redirect to /sign-in (see
        // `isRenewalVerdict` and core's `REFRESH_UNAVAILABLE`).
        //
        // The one case that still has to settle is a COLD start: the
        // bootstrap probe below is what resolves `"initializing"`, and
        // leaving it unresolved hangs every query hook gated on
        // `whenReady()` forever. There we settle quietly
        // (`markUnauthenticated()`, no banner) — the app renders signed-out
        // and a reload once the backend is back finds the cookie session.
        console.warn(
          "stapel-auth: session refresh got no verdict (neither 401 nor 403) — keeping the session",
          error
        );
        if (sessionManager.getStatus() === "initializing") {
          unanswered = state.user === null;
          sessionManager.markUnauthenticated();
        }
        settleSearch(mine, { reason: "no_answer" });
        return REFRESH_UNAVAILABLE;
      }
      unanswered = false;
      settleSearch(mine, refusal(error));
      const code = error instanceof StapelApiError ? error.code : "";
      const reason: TeardownReason = code === REFRESH_REVOKED ? "revoked" : "expired";
      // A start that joins while the loss is told finds a renewal that is answered.
      const wasProbe = mine.probe;
      await settleRefreshFailure(reason, mine);
      if (wasProbe) {
        // `null` is core's "the credential is dead" signal, and core acts
        // on it — `refresh()` calls `sessionLost()` itself as a fallback
        // net. That net is right for a live 401 and wrong for a probe: a
        // SEARCH that found nothing must not tear down a session someone
        // else established (the /me-answered-200 race in the strobe
        // incident). Reporting the status the probe settled on leaves
        // core's `setStatus` a no-op and skips the net entirely.
        const settled = sessionManager.getStatus();
        return settled === "initializing" ? "unauthenticated" : settled;
      }
      return overtaken();
    } finally {
      if (mine === latest) renewal = null;
    }
  }

  const sessionManager = createSessionManager({
    doRefresh: async () => {
      const mine: RefreshRun = {
        probe: searching,
        cold: sessionManager.getStatus() === "initializing",
        after: renewals,
      };
      run = latest = mine;
      searching = false;
      try {
        return await refreshSession(mine);
      } finally {
        if (run === mine) run = null;
        if (asked?.late) asked = null;
      }
    },
    ...(options.onSessionLost !== undefined
      ? { onSessionLost: options.onSessionLost }
      : {}),
    // Straight through to core, which owns both defaults.
    ...(options.refreshHandoffWindowMs !== undefined
      ? { refreshHandoffWindowMs: options.refreshHandoffWindowMs }
      : {}),
    ...(options.readSessionHint !== undefined
      ? // Core would mark what it says, also after a sign-out.
        { readSessionHint: () => (signedOut ? null : (options.readSessionHint?.() ?? null)) }
      : {}),
  });

  /**
   * A visitor marked from `onTeardown` may have got a session of their own since: a
   * mark that changes nothing is not told. The check of the sign-out finds it.
   */
  async function askWhose(): Promise<void> {
    if (tearingDown || !visitorShown() || ownState() !== "unconfirmed") return;
    asksWhose = true;
    try {
      await retrySignOut();
    } finally {
      asksWhose = false;
    }
  }

  /**
   * The renewal request: the one under way, if there is one for this session. A
   * second with the same token would be a replay to a server that has rotated it.
   */
  function renew(): Promise<AuthTokens> {
    if (asked?.turn === turn && performance.now() - asked.since < RENEWAL_LIVES_MS) return asked.request;
    const request = resolveRefreshApi().tokenRefresh(cookieMode ? undefined : (state.tokens?.refresh ?? undefined));
    const mine: RenewalAsked = { id: newId(), request, turn, since: performance.now() };
    asked = mine;
    notes.renewals.add(mine.id);
    const answered = (): void => {
      if (!mine.ending) notes.renewals.remove(mine.id);
      if (asked !== mine) return;
      const late = renewal === null && mine.turn === turn && state.user === null;
      if (late && startProblem?.reason === "no_answer" && !signedOut) {
        // The screen has given up on it: it is read like any other.
        mine.late = true;
        void look();
        return;
      }
      asked = null;
      if (late && ownNote !== null && repeating === null) void retrySignOut();
    };
    request.then(answered, answered);
    return request;
  }

  // The mechanical cleanup half of §43.3: this session's own cache (local
  // state + persisted storage) is registered on the SAME logout-hook
  // registry every other `@stapel/*-react` pair uses, instead of a bespoke
  // inline call site. Runs on BOTH `logout()` and an involuntary `sessionLost()`.
  sessionManager.registerLogoutHook(() => {
    unanswered = false;
    startProblem = undefined;
    seen = undefined;
    pageSid = undefined;
    const signedOutId = state.user?.id;
    // Also over a sign-in committed before this hook ran: it is cleared with the rest.
    if (tearingDown) signedOut = true;
    // Ended by the manager: what was asked for before counts for nothing.
    else turn += 1;
    setState({ user: null, tokens: null });
    void signUpStep.forget();
    // RETURNED, not fire-and-forget (owner-reported live incident,
    // 2026-07-26: "redirect stroboscope, /app ↔ /sign-in in a loop").
    //
    // `runLogoutHooks` awaits every hook — so a hook that starts an async
    // wipe and returns `undefined` tells the session manager the teardown is
    // complete while the delete is still in flight. The host's
    // `onSessionLost` policy then runs, and a hard `window.location.href`
    // redirect tears the page down BEFORE IndexedDB commits the delete. The
    // reloaded page restores the very user that was supposed to be gone, the
    // sign-in screen sees a session and bounces to /app, /app's refresh 401s
    // again — and the loop only stops if a wipe happens to win a race
    // against a navigation. That is exactly what "it flickered and then
    // settled" looks like from the outside.
    return within(forgetStored(signedOutId), STORAGE_DELETE_MS);
  });

  /** Deletes the stored session of `userId`: another tab may have stored another one. */
  async function forgetStored(userId: string | undefined): Promise<void> {
    const storage = options.storage;
    if (!storage) return;
    const whoever = endsStored;
    const startedAfter = signOuts;
    let stored: PersistedSession | undefined;
    try {
      stored = (await storage.get(persistKey)) as PersistedSession | undefined;
    } catch {
      // Not readable: deleted all the same.
    }
    if (whoever && tearingDown && startedAfter === signOuts) storedPair = stored?.tokens ?? null;
    // Somebody has signed in here meanwhile and stored their own.
    if (state.user !== null) return;
    if (whoever || stored?.user == null || stored.user.id === userId) await storage.del(persistKey);
  }

  /** Another session is here from now on. */
  function newTurn(): void {
    turn += 1;
    seen = undefined;
    pageSid = undefined;
    searching = false;
    renewal?.overtake();
  }

  /** It only grows. */
  function seeAt(server: number, device: number | undefined): void {
    if (server <= (seen ?? 0)) return;
    seen = server;
    seenAt = device;
  }

  /** The server has just answered as to somebody with this session. */
  function see(): void {
    const server = options.serverTime?.();
    if (server !== undefined) seeAt(Math.floor(server) + DATE_STEP_MS, Date.now());
  }

  function adopt(response: AuthResponse): void {
    newTurn();
    see();
    pageSid = sessionOf(response.user, response.tokens);
    dropNote();
    signedOut = false;
    setState(
      { user: response.user, tokens: response.tokens },
      {
        released: response.contact_released_from_another_account === true,
        credentials: knownCredentials(response.credentials_removed),
      }
    );
    persist();
    if (response.user.is_anonymous) {
      sessionManager.markAnonymous();
    } else {
      sessionManager.markAuthenticated();
    }
  }

  /** `me/`, asked in the turn `askedIn`, was answered. Stored once by a page: a renewal stores it as well. */
  function named(user: StapelUser, askedIn: number): void {
    // Of another account: the id here stays, so that a sign-out does not end that session.
    if (askedIn !== turn || state.user?.id !== user.id) return;
    pageSid = user.session_id;
    see();
    if (seenStored || seen === undefined) return;
    seenStored = true;
    storeInto({ seen, seenAt });
  }

  function dismissContactReleased(): void {
    if (releasedNotice !== "shown") return;
    releasedNotice = "dismissed";
    setState(state);
    storeInto({ releasedNotice });
  }

  function dismissCredentialsRemoved(): void {
    if (!removedCredentials?.length) return;
    removedCredentials = [];
    setState(state);
    storeInto({ removedCredentials });
  }

  /** Only the change: another tab may have stored a newer session by now. */
  function storeInto(change: Partial<PersistedSession>): void {
    const storage = options.storage;
    const account = state.user?.id;
    const store = async (): Promise<void> => {
      const stored = (await storage?.get(persistKey)) as PersistedSession | undefined;
      if (stored?.user == null || stored.user.id !== account) return;
      const grown = (stored.seen ?? 0) > (change.seen ?? 0) ? { seen: stored.seen, seenAt: stored.seenAt } : {};
      await storage?.set(persistKey, { ...stored, ...change, ...grown });
    };
    storing = storing.then(store, store);
  }

  /**
   * Resolves who a bare token pair belongs to (`setTokens`'s LAYER B below).
   * Routed through `refreshApi` (no `onAuthRefresh` seam) for the SAME
   * reentrancy reason `doRefresh`'s own refresh call is: this can run
   * INSIDE the core `SessionManager`'s single-flight `refresh()` window
   * (the `doRefresh` → `setTokens` path), and a 401 here through the
   * seam-carrying main client would call back into the very `refresh()`
   * promise this is nested inside and deadlock (`AuthSessionOptions
   * .refreshApi`'s doc). Bearer mode auth still rides correctly: `state
   * .tokens` is updated (below, BEFORE this is called) to the new pair
   * first, and `createAuthRuntime`'s dedicated refresh client reads its
   * bearer token from this same session's `getAccessToken()` — no manual
   * header plumbing needed, and no `stapel/no-string-paths` bypass either.
   */
  async function resolveUserAfterTokens(): Promise<StapelUser> {
    const user = await within(resolveRefreshApi().me(), ANSWER_MS);
    if (user === undefined) throw new Error("no answer to me/");
    return user;
  }

  function setTokens(tokens: AuthTokens): Promise<RefreshOutcome> {
    newTurn();
    dropNote();
    return commitTokens(tokens);
  }

  async function commitTokens(tokens: AuthTokens, mine?: RefreshRun): Promise<RefreshOutcome> {
    signedOut = false;
    const startedIn = turn;
    const taken = (renewals += 1);
    const isOver = (): boolean => startedIn !== turn || taken !== renewals;
    see();
    // The cookies may be of another account by now: like `me/` about one, it says nothing here.
    if (state.user === null || isOf(state.user.id, tokens)) pageSid = sessionOf(null, tokens);
    if (state.user !== null) {
      // Known session already — ordinary token rotation (a live 401 retry,
      // or any refresh where the user is already resolved). No need to
      // re-resolve who they are.
      setState({ user: state.user, tokens });
      persist();
      if (state.user.is_anonymous) {
        sessionManager.markAnonymous();
        return "anonymous";
      }
      sessionManager.markAuthenticated();
      return "authenticated";
    }
    // LAYER B (owner incident, 2026-07-20; composes with the bearer-mode
    // `bootstrapProbe` fix in 3747681): tokens with NO known user. Two call
    // sites land here — `doRefresh`'s bootstrap/refresh success branch
    // (`RefreshResponse`/`TokenPairResponse`, api/types.ts, is access+
    // refresh ONLY, never a user) and `QrLogin.tsx`'s `login_request`
    // fulfilment (`onAuthenticated: (tokens) => session.setTokens(tokens)`
    // — the QR `fulfilled` payload is token-only too). LAYER A's
    // `computeStatus` already makes `authenticated && user==null`
    // unrepresentable in `state` itself, but that alone would leave a
    // perfectly good set of tokens stuck "anonymous" forever — this
    // resolves who they belong to before the session can honestly call
    // itself signed in, the same way `adopt()` always has.
    setState({ user: null, tokens }); // held, not yet authenticated — see computeStatus
    try {
      const user = await resolveUserAfterTokens();
      if (isOver()) return overtaken();
      see();
      pageSid = user.session_id;
      setState({ user, tokens });
      persist();
      if (user.is_anonymous) {
        sessionManager.markAnonymous();
        return "anonymous";
      }
      sessionManager.markAuthenticated();
      return "authenticated";
    } catch (error) {
      if (isOver()) return overtaken();
      if (!isAuthVerdict(error)) {
        // `me()` never reached a verdict (backend down mid-redeploy, 5xx,
        // timeout — see `isAuthVerdict`). The tokens we were just handed are
        // almost certainly fine, so they are KEPT, not thrown away: clearing
        // them here would end a live session over a transient outage, which
        // is the same bug the refresh path above fixes. Reported as
        // `"unavailable"` so the caller doesn't read it as a loss either.
        console.warn(
          "stapel-auth: token refresh succeeded but user resolution could not reach a verdict — keeping the tokens",
          error
        );
        unanswered = true;
        if (sessionManager.getStatus() === "initializing") {
          sessionManager.markUnauthenticated();
        }
        settleSearch(mine, { reason: "no_answer" });
        return REFRESH_UNAVAILABLE;
      }
      // The server ANSWERED that these tokens are no good — the
      // failure-handling half of the gate: never leave dangling tokens
      // claiming a session that was never actually confirmed.
      // `settleRefreshFailure` keeps the existing established-vs-never-
      // established distinction, so this never fires a "session expired"
      // banner for a session that hadn't actually started yet. Never throws.
      console.warn(
        "stapel-auth: token refresh succeeded but user resolution was rejected — clearing tokens, settling unauthenticated",
        error
      );
      unanswered = false;
      settleSearch(mine, refusal(error));
      setState({ user: null, tokens: null });
      persist();
      await settleRefreshFailure("expired", mine);
      return overtaken();
    }
  }

  function onAuthRefresh(): Promise<string | null> {
    // `""` (not `null`) on a successful cookie-mode refresh (owner-diagnosed
    // live incident, 2026-07-17): `getAccessToken()` is ALWAYS null in
    // cookie mode (no bearer token, ever — see its own doc), but `null` is
    // core's `@stapel/core` client's signal for "refresh FAILED, give up".
    // Collapsing "succeeded with no token to attach" into that same `null`
    // made every cookie-mode 401 retry throw the original error instead of
    // ever re-issuing the request (`client.ts`'s `StapelClientOptions.
    // onAuthRefresh` doc has the full three-outcome contract).
    return sessionManager.refresh().then((ok) => (ok ? (getAccessToken() ?? "") : null));
  }

  function getAccessToken(): string | null {
    return cookieMode ? null : (state.tokens?.access ?? null);
  }

  /**
   * Explicit logout (owner-diagnosed live incident, 2026-07-17, a client
   * race): local teardown runs FIRST, the server revoke is best-effort
   * AFTER. This used to await the network revoke before any local
   * teardown — in the window between the server honoring that revoke and
   * this function getting back around to `sessionManager.logout()`, a
   * parallel authenticated request (e.g. a `Navbar` still holding a stale
   * query) would 401, retry its own refresh against the now-revoked token,
   * fail, and race a `sessionLost('expired')` teardown in ahead of the
   * explicit logout — rendering a "session expired" banner on a logout the
   * user asked for themselves.
   *
   * Two independent layers close that race, deliberately combined rather
   * than either alone: (1) local teardown no longer waits on the network at
   * all, so the window shrinks to the (synchronous-ish) local
   * teardown/hook-running itself; (2) `sessionManager.logout()` also holds
   * core's `loggingOut` guard for that whole window, so `sessionLost()`
   * calls racing in during it (e.g. from `settleRefreshFailure` above) are
   * no-ops regardless of exactly how the two overlap in time.
   *
   * The teardown erases the pair, so it is taken first and the request names the
   * session with it. In cookie mode the pair in memory may be older than the
   * cookies: they alone name the session. Called again during the teardown, it is
   * the same sign-out.
   */
  function logout(): Promise<SignOutResult> {
    if (tearingDown && leaving?.turn === turn) return leaving.result;
    const result = signOutHere();
    leaving = { turn, result };
    return result;
  }

  async function signOutHere(): Promise<SignOutResult> {
    // First of all: the page may be left at any moment from here.
    const nobody = isNobody();
    const id = nobody ? storedId() : noteSignOut();
    if (!nobody) pressing = true;
    // Mechanical cleanup (the registered hook, incl. this session's own
    // local-state/persisted-storage clear) + the host notification run
    // FIRST — logout is instant from the user's perspective and never
    // depends on (or is raced by) the network revoke below.
    const signOut = ++signOuts;
    turn += 1;
    signedOut = true;
    endsStored = restoring || sessionManager.getStatus() === "initializing";
    const tokens = cookieMode ? null : (state.tokens ?? ownPair);
    const sessionId = pageSid;
    // One of the ended session: the request does not wait for it.
    const earlier = signInsUnderWay(session);
    const renewed = endAsked(id, Promise.resolve());
    const renewing = renewed !== undefined || notes.renewals.out() > 0;
    renewal?.overtake();
    let answered = (): void => undefined;
    const first = new Promise<void>((resolve) => (answered = resolve));
    holdSignIns(session, Promise.all([first, renewed]));
    let result: SignOutResult;
    try {
      await tearDown();
    } finally {
      // In the same task: a host may leave the page from `onTeardown`.
      const pair = tokens ?? storedPair;
      storedPair = null;
      if (id !== undefined && ownNote === id) ownPair = pair;
      // Neither a pair nor cookies of this mode: a 200 is about no session.
      const nameless = !cookieMode && pair === null && nobody && id !== undefined;
      const ending =
        id !== undefined && ownState(id) === "incomplete"
          ? Promise.resolve<SignOutAnswer>("incomplete")
          : cookieMode
            ? endByCookies(session, resolveApi, () => signedIn() || !stands(id, begunHere), earlier, sessionId)
            : endPair(pair, () => void settleSignOut(id, "ended"));
      const checked = renewing ? ending.then((answer) => checkEnded(id, answer, begunHere)) : ending;
      const settled = checked.then((answer) =>
        answer === "newer" ? settleMismatch(id) : settleSignOut(id, nameless && answer === "ended" ? "no_answer" : answer)
      );
      void ending.then(answered);
      void settled.then(({ confirmed }) => confirmed && signOut === signOuts && renewVisitor());
      result = (await within(settled, LOGOUT_ANSWER_MS)) ?? settleSignOut(id, "no_answer");
      // A sign-in in another tab has taken the note away meanwhile.
      if (pressing && ownNote !== null && !notes.read() && !noteHere(ownNote)) settledElsewhere();
      if (signOut === signOuts) pressing = false;
      // Pressed in another tab at the same time.
      void heedNote();
    }
    return result;
  }

  async function tearDown(): Promise<void> {
    let finished = false;
    tearingDown = true;
    marked = false;
    forgetSignIns(session);
    try {
      await within(
        sessionManager.logout().then(() => {
          finished = true;
          keepNewcomer();
        }),
        LOGOUT_HOOKS_MS
      );
      // Core says so itself once the last hook is done; one may never be.
      if (!finished && state.user === null) sessionManager.markUnauthenticated();
      options.onTeardown?.("logout");
    } finally {
      // A mark set from `onTeardown` shows the visitor; it is not a sign-in.
      tearingDown = false;
      signedOut = !signedIn();
    }
  }

  /** `onTeardown` marked a visitor, or there is none. */
  function visitorShown(): boolean {
    const status = sessionManager.getStatus();
    return status === "authenticated" || status === "anonymous";
  }

  /** Nothing of the ended session is left to renew: the mark of a visitor may stand. */
  function renewVisitor(): void {
    if (!tearingDown && visitorShown()) signedOut = false;
  }

  const isNobody = (): boolean =>
    state.user === null && state.tokens === null && sessionManager.getStatus() === "unauthenticated";

  /** What an earlier sign-out left. */
  function storedId(): string | undefined {
    const note = notes.read() ?? noteHere(ownNote);
    return note ? idOf(note) : undefined;
  }

  /**
   * The note with this `id`; where none is stored, the one this page lives by, as it
   * last knew it. A press over which another page has begun a sign-in has no more to say.
   */
  function noteHere(id: string | null | undefined): SignOutNote | null {
    const note = notes.read();
    if (note) return idOf(note) === id ? note : null;
    if (!kept || id !== ownNote || idOf(kept) !== id) return null;
    if (pressing && kept.signIn !== begunHere && signInBegun(kept)) return null;
    alone = true;
    return kept;
  }

  /** Changes the note with this `id`: one that is not stored any more, on this page only. */
  function rewrite(id: string, next: SignOutNote): void {
    const stored = notes.read();
    if (stored && idOf(stored) === id) notes.write(next);
    if (ownNote === id) kept = next;
  }

  /** What the note says, if it is the one with this `id`. */
  function ownState(id: string | null = ownNote): ReturnType<typeof stateOf> | undefined {
    const note = noteHere(id);
    return note ? stateHere(note) : undefined;
  }

  /** `incomplete` of a page without the pair says nothing about the pair here. */
  function stateHere(note: SignOutNote): ReturnType<typeof stateOf> {
    return stateOf(ownPair && signOut?.reason !== "incomplete" ? { ...note, incomplete: undefined } : note);
  }

  /** The id of the session on this page, if it is known. */
  function sidHere(): string | undefined {
    return cookieMode ? pageSid : sessionOf(state.user, state.tokens);
  }

  /** Writes the note of the session on this page. */
  function noteSignOut(): string {
    const named = sidHere();
    // A session is not dated later than it was seen; the next one begins after this.
    const here = options.serverTime?.();
    const known = seen ?? here;
    // `seen` alone, or with an answer that may be cached: another session may have begun
    // since. Such an answer is a present one if the two clocks are as far apart as then.
    const apart = (options.serverAhead?.() ?? NaN) - ((seen ?? NaN) - (seenAt ?? NaN));
    const tells = here !== undefined || Math.abs(apart) < CLOCKS_AGREE_MS;
    const at = known && tells ? Math.floor(Math.max(known, here ?? options.serverTime?.(true) ?? 0)) : undefined;
    const id = newId();
    kept = {
      id,
      account: state.user?.id ?? null,
      ...(named !== undefined ? { sid: named } : {}),
      ...(at !== undefined ? { at } : { at: Date.now(), device: true }),
      begun: true,
    };
    alone = false;
    notes.write(kept);
    notes.claim(id);
    ownNote = id;
    return id;
  }

  function showSignOut(next: SignOutState | undefined): void {
    if (signOut?.reason === next?.reason && signOut?.retrying === next?.retrying) return;
    signOut = next;
    if (next?.reason === "no_answer" && typeof window !== "undefined")
      window.addEventListener("online", onOnline, { once: true });
    setState(state);
  }

  const onOnline = (): void => void retrySignOut();

  /** This page lives by no note any more. */
  function leaveNote(): void {
    ownNote = null;
    alone = pressing = false;
    ownPair = null;
    stopWaiting();
    if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
    showSignOut(undefined);
  }

  /** Another page has had the answer: a visitor here may renew again. */
  function settledElsewhere(): void {
    const wasAsked = signOut?.reason === "unknown";
    if (!notes.read()) renewVisitor();
    leaveNote();
    if (!wasAsked) return;
    // The question was one for all tabs. Whose session is there now, if one is, the server
    // says; the tab of the answer may be renewing it.
    // In turn: every tab that asked hears of it at the same moment. The form is there meanwhile.
    const askedIn = turn;
    const lookNow = (): Promise<void> =>
      notes.renewals.none().then(() => {
        const signingIn = signInsUnderWay(session).size > 0;
        if (askedIn === turn && isNobody() && !signingIn && !notes.read()) return showSession();
      });
    void inTurn(lookNow, RENEWAL_LIVES_MS);
  }

  /** Once, one tab after the other. A page that may not lock, or is not let in within `ms`, goes on without. */
  async function inTurn<T>(act: () => Promise<T>, ms: number): Promise<T> {
    const locks = typeof navigator === "undefined" ? undefined : (navigator as Partial<Navigator>).locks;
    let acting: Promise<T> | undefined;
    const once = (): Promise<T> => (acting ??= act());
    if (locks) {
      const locked = new Promise<void>((resolve) => {
        const run = (): Promise<T> => {
          resolve();
          return once();
        };
        locks.request(notes.key, run).catch(() => resolve());
      });
      await within(locked, ms);
    }
    return once();
  }

  /** Answered, or somebody has signed in here. */
  function dropNote(): void {
    notes.write(null);
    kept = null;
    leaveNote();
  }

  /**
   * No other note is there and no sign-in has begun since, in any tab; `but` is one that
   * was waited for. Asked anew before each request. That none is there says nothing: a
   * host has cleared it, here or in another tab, and the session is still to be ended.
   */
  function stands(id: string | undefined, but?: number): boolean {
    const note = notes.read() ?? kept;
    return id === undefined || (note !== null && idOf(note) === id && (note.signIn === but || !signInBegun(note)));
  }

  /**
   * What the renewal on its way brings is ended too, once it is there and `ready`:
   * until then the note stays, for the next page as well.
   */
  function endAsked(id: string | undefined, ready: Promise<unknown>): Promise<SignOutAnswer | undefined> | undefined {
    const mine = asked;
    if (!mine) return undefined;
    let dead = false;
    const sid = noteHere(id)?.sid;
    const ending = Promise.all([mine.request, ready]).then(
      ([pair]) => endRenewed(pair, id, sid),
      (error: unknown) => void (dead = refused(error))
    );
    mine.ending = ending.then(async (answer) => {
      // It brought nothing: the first answer holds.
      const last = answer ?? (id !== undefined && endedId === id ? "ended" : undefined);
      // Refused: the server itself says that there is no such session.
      if (last === "newer") await settleMismatch(id);
      else if (last !== undefined) settleSignOut(id, dead ? last : await checkEnded(id, last, undefined, mine.id), mine.id);
      notes.renewals.remove(mine.id);
      return answer;
    });
    return mine.ending;
  }

  /**
   * With a renewal out at the press the cookies may have changed under the request:
   * its 200 is checked. While another one is out it confirms nothing anyway.
   */
  async function checkEnded(
    id: string | undefined,
    said: SignOutAnswer,
    but?: number,
    renewal?: string
  ): Promise<SignOutAnswer> {
    const note = noteHere(id);
    if (said !== "ended" || !cookieMode || !note || notes.renewals.out(renewal) > 0) return said;
    const found = await askEnded(note, resolveRefreshApi(), () => stands(id, but));
    return found === "overtaken" ? "no_answer" : found;
  }

  /**
   * The cookies are of another session than the one named at the press. It may be the
   * same person's, begun since this page last heard: then they are asked.
   */
  async function settleMismatch(id: string | undefined): Promise<SignOutResult> {
    const note = noteHere(id);
    if (!cookieMode || !note || id === undefined) return settleSignOut(id, "newer");
    // The note of the session named goes. This one names none and its time compares with
    // none, so whoever reads it has to ask; what was still to be sent for the first is not.
    const next = {
      ...note,
      id: newId(),
      sid: undefined,
      at: Date.now(),
      device: true,
      begun: undefined,
      renewal: undefined,
    };
    rewrite(id, next);
    notes.claim(next.id);
    if (ownNote === id) ownNote = next.id;
    const user = await within(resolveRefreshApi().me(), ANSWER_MS).catch(() => undefined);
    return settleSignOut(next.id, user && verdictOn(next, whose(user, undefined)) === "other" ? "newer" : "unknown");
  }

  /** Another tab's renewal is out: that tab ends what it brings, or is closed. */
  function checkOnceSettled(): Promise<void> {
    return (checking ??= notes.renewals.none().then(() => {
      checking = null;
      return retrySignOut();
    }));
  }

  function settleSignOut(id: string | undefined, said: SignOutAnswer | "unknown", renewal?: string): SignOutResult {
    const note = noteHere(id);
    const told = note && stateHere(note);
    let answer = said;
    if (said === "ended" && note && notes.renewals.out(renewal) > 0) {
      // A renewal that is out can still bring the session back.
      answer = "no_answer";
      endedId = id;
      void checkOnceSettled();
      if (signOut === undefined && note.begun) {
        // Most are answered at once: nothing to tell anybody.
        void within(notes.renewals.none(), RENEWAL_SHOWN_MS).then(() => {
          if (ownNote === id && signOut === undefined && ownState(id)) settleSignOut(id, "no_answer");
        });
        return { confirmed: false, reason: "no_answer" };
      }
    }
    // What another page has heard for good meanwhile counts for more than nothing heard here.
    if ((answer === "no_answer" || answer === "unknown") && (told === "incomplete" || told === "refused")) answer = told;
    const reason = answer === "incomplete" || answer === "refused" || answer === "unknown" ? answer : "no_answer";
    if (note && id !== undefined) {
      if (answer === "ended" || answer === "newer") {
        if (ownNote === id) renewVisitor();
        dropNote();
      } else {
        // Another tab may still have the pair to repeat it with.
        const silent = reason === "incomplete" && !cookieMode && ownPair === null;
        const flag = !silent && (reason === "incomplete" || reason === "refused") ? { [reason]: true } : {};
        rewrite(id, { ...note, begun: undefined, ...flag });
        if (ownNote === id) showSignOut({ reason });
      }
    }
    return answer === "ended" ? { confirmed: true } : { confirmed: false, reason };
  }

  function retrySignOut(sure?: boolean): Promise<void> {
    if (repeating) return repeating;
    const mine: Promise<void> = repeatNoted(sure).finally(() => {
      if (repeating === mine) repeating = null;
    });
    return (repeating = mine);
  }

  async function finishSignOut(): Promise<void> {
    if (signOut?.reason !== "unknown") return;
    const id = ownNote;
    // A check under way asks for less.
    await repeating;
    // The person was asked about this sign-out, not about one noted since.
    if (ownNote === id) await retrySignOut(true);
  }

  async function staySignedIn(): Promise<void> {
    if (signOut?.reason !== "unknown") return;
    // Told before the note goes: the other tabs renew after this one.
    const id = newId();
    notes.renewals.add(id);
    dropNote();
    try {
      await showSession();
    } finally {
      notes.renewals.remove(id);
    }
  }

  /** The person or `me/` has said that there is one: no hint is asked for. */
  async function showSession(): Promise<void> {
    signedOut = false;
    unanswered = true;
    await look();
  }

  function stopWaiting(): void {
    waits.forEach(clearTimeout);
    waits = [];
  }

  /** Lives by a note that another page has written, or this one before a reload. */
  function follow(note: SignOutNote): void {
    const said = stateHere(note);
    if (said === "begun") {
      if (waits.length > 0) return;
      waits = [
        setTimeout(() => signOut ?? showSignOut({ reason: "no_answer" }), LOGOUT_ANSWER_MS),
        setTimeout(finishForOthers, OTHERS_FINISH_MS),
      ];
    } else if (said === "unconfirmed") {
      const waited = waits.length > 0;
      stopWaiting();
      if (signOut === undefined) showSignOut({ reason: "no_answer" });
      else if (!waited) return;
      waits = [setTimeout(finishForOthers, 0)];
    } else {
      stopWaiting();
      showSignOut({ reason: said });
    }
  }

  function finishForOthers(): void {
    waits = [];
    // Without its pair a bearer page has nothing to finish it with.
    if (!cookieMode && ownPair === null) return;
    void (notes.renewals.out() > 0 ? checkOnceSettled() : retrySignOut());
  }

  async function repeatNoted(sure?: boolean): Promise<void> {
    const id = ownNote;
    const said = ownState();
    if (id === null || said === undefined || said === "incomplete") return;
    // Gone before this began: cleared by the host. Gone meanwhile: another tab has had
    // the answer, whose word may come later than this look.
    const stored = notes.read() !== null;
    const look = (): SignOutNote | null => (stored && !notes.read() ? null : noteHere(id));
    stopWaiting();
    // A refused one is not sent again: only whose session is there is asked.
    if (said !== "refused") showSignOut({ reason: sure ? "unknown" : "no_answer", retrying: true });
    let result = await inTurn(() => repeatOnce(id, look, sure), ANSWER_MS);
    if (ownNote !== id) return;
    // Another tab has had the answer.
    if (!look()) return settledElsewhere();
    // Another page has heard meanwhile that it was ended in part: that took the cookies.
    if (ownState(id) === "incomplete" && (result === "over" || result === "ended")) result = "incomplete";
    // The cookies are not of the account stored here, if it is another one than the note's.
    if (cookieMode && !["newer", "no_answer", "overtaken"].includes(result)) void options.storage?.del(persistKey);
    if (result === "newer") {
      dropNote();
      // A renewal that waits for this goes on by itself.
      if (asksWhose) signedOut = false;
      else {
        // The check is over: the renewal, once it has its turn, may have to ask for another.
        repeating = null;
        await showSession();
      }
    } else if (result === "over") {
      // Bearer mode: that was about cookies, and the pair went with its page.
      settleSignOut(id, cookieMode ? "ended" : "incomplete");
    } else if (said !== "refused") {
      settleSignOut(id, result === "overtaken" ? "no_answer" : result);
    }
  }

  /** Under the lock: another tab may have settled it meanwhile. */
  function repeatOnce(id: string, look: () => SignOutNote | null, sure?: boolean): Promise<CheckResult> {
    const note = look();
    if (!note) return Promise.resolve("overtaken");
    if (stateHere(note) === "incomplete") return Promise.resolve("incomplete");
    if (ownPair && note.refused) return Promise.resolve("refused");
    if (ownPair) {
      const ended = (): void => void settleSignOut(id, "ended");
      const answer = endSession(repeatApi, repeatApi, ownPair, ended);
      return within(answer, ANSWER_MS).then((said) => {
        // The pair names the session: a late 200 is about it as well.
        if (said === undefined) void answer.then((late) => late === "ended" && ended());
        return said ?? "no_answer";
      });
    }
    return repeatSignOut(note, {
      api: resolveRefreshApi(),
      stands: () => {
        // Whoever signs in on this page takes the note away.
        const current = look();
        return current !== null && current.signIn === note.signIn;
      },
      // Another page's is out: a second one with the same cookies would be a replay.
      renew: () => {
        const joins = asked?.turn === turn ? asked.id : undefined;
        if (notes.renewals.out(joins) === 0) return renew();
        void checkOnceSettled();
        return Promise.reject(new Error("a renewal is on its way"));
      },
      end: (sessionId) => endSession(resolveRefreshApi, resolveRefreshApi, null, undefined, sessionId),
      hold: (request) => holdSignIns(session, request),
    }, sure);
  }

  function dismissSignOut(): void {
    const note = notes.read() ?? noteHere(ownNote);
    if (note?.incomplete || note?.refused || signOut?.reason === "incomplete") dropNote();
  }

  function signInStarts(): () => void {
    const note = notes.read() ?? noteHere(ownNote);
    if (!note) return () => undefined;
    const id = idOf(note);
    // One of its own, also within the millisecond of another.
    const signIn = Date.now() + (note.signIn === Date.now() ? 1 : 0);
    begunHere = signIn;
    rewrite(id, { ...note, signIn });
    return () => {
      refusedSignIns.set(signIn, note.signIn);
      const current = noteHere(id);
      if (current?.signIn !== signIn) return;
      // The one before it may have been refused meanwhile.
      let before = note.signIn;
      while (before !== undefined && refusedSignIns.has(before)) {
        const earlier = refusedSignIns.get(before);
        refusedSignIns.delete(before);
        before = earlier;
      }
      rewrite(id, { ...current, signIn: before });
    };
  }

  // Another page signed out, or got its answer.
  notes.onWritten((note, removed) => {
    if (note && idOf(note) === ownNote) kept = note;
    // A start and a teardown read it themselves.
    if (tearingDown || sessionManager.getStatus() === "initializing") return;
    if (note === null) {
      if (ownNote !== null && !pressing && (removed || !alone)) settledElsewhere();
    } else if (idOf(note) === ownNote) follow(note);
    else void heedNote(note);
  });

  /** With cookies the stored user's may be of an earlier session. */
  function storedSid(stored: PersistedSession | undefined): string | undefined {
    return cookieMode || !stored ? undefined : sessionOf(stored.user, stored.tokens);
  }

  /** A session of this browser, as far as the page knows. */
  function whose(user: StapelUser | null, sid: string | undefined): CurrentSession | null {
    return user && { account: user.id, sid: sid ?? null, created_at: null };
  }

  /**
   * A note of another page, whose word may not have come through yet: unless the
   * session here is known to be another one, this page is signed out as well.
   */
  function heedNote(note = notes.read()): Promise<void> | undefined {
    if (!note || tearingDown || idOf(note) === ownNote) return undefined;
    // Its cookies are gone: those a page finds are of another session.
    if (state.user === null && note.incomplete) return undefined;
    // Settled already, and nobody is shown here.
    if (!notes.read() && !isShown()) return undefined;
    const verdict = verdictOn(note, whose(state.user, sidHere()));
    if (verdict === "other") return undefined;
    return signOutWith(note, !cookieMode && verdict === "applies" ? state.tokens : null);
  }

  const isShown = (): boolean =>
    state.user !== null || state.tokens !== null || sessionManager.getStatus() === "authenticated";

  /** The session was signed out of elsewhere: that page sends the request, or this one later. */
  async function signOutWith(note: SignOutNote, pair: AuthTokens | null): Promise<void> {
    const id = idOf(note);
    const status = sessionManager.getStatus();
    signOuts += 1;
    leaveNote();
    signedOut = true;
    ownNote = id;
    kept = note;
    ownPair = pair;
    // Where nobody is shown there is nothing to tear down.
    const shown = isShown();
    const tornDown = shown ? tearDown() : Promise.resolve();
    if (!shown && status === "initializing") sessionManager.markUnauthenticated();
    void endAsked(id, tornDown);
    newTurn();
    await tornDown;
    if (ownNote !== id) return;
    const left = notes.read();
    if (left && idOf(left) === id) follow(left);
    else settledElsewhere();
  }

  // A host that signs in by its own code tells only the core manager.
  let statusBefore = sessionManager.getStatus();
  sessionManager.subscribe((status) => {
    const before = statusBefore;
    statusBefore = status;
    if (tearingDown) return;
    // At a start it is no other session: it is the one being looked for.
    if (before !== "initializing" && !searching && !run?.probe) turn += 1;
    marked = visitorShown();
    if (!marked) return;
    signedOut = false;
    if (ownNote !== null) dropNote();
  });

  /** The manager ends a teardown signed out, also when somebody signed in while the hooks ran. */
  function keepNewcomer(): void {
    if (state.user?.is_anonymous) sessionManager.markAnonymous();
    else if (state.user) sessionManager.markAuthenticated();
  }

  function signedIn(): boolean {
    return state.user !== null || state.tokens !== null || marked || signInAnswered(session);
  }

  const repeatApi = (): AuthApi => options.signOutRepeatApi ?? resolveApi();

  /** With the cookies, to have them removed, unless they are somebody else's. */
  function endPair(tokens: AuthTokens | null, ended: () => void): Promise<SignOutAnswer> {
    return endSession(signedIn() ? repeatApi : resolveApi, repeatApi, tokens, ended);
  }

  /** A renewal answered after the sign-out: what it brought is ended too. */
  async function endRenewed(
    pair: AuthTokens | null | undefined,
    id: string | undefined,
    sid: string | undefined
  ): Promise<SignOutAnswer | undefined> {
    if (!cookieMode) {
      return pair?.access && pair.refresh ? endSession(repeatApi, repeatApi, pair) : undefined;
    }
    // The first request has yet to leave, and carries the cookies just set.
    if (tearingDown) return undefined;
    const ended = endByCookies(session, resolveApi, () => signedIn() || !stands(id), undefined, sid);
    holdSignIns(session, ended);
    return ended;
  }

  /**
   * Bootstrap probe (owner-diagnosed live incident, 2026-07-17; gating
   * fixed 2026-07-19 after a bearer-mode consumer report — a client fleet's
   * migrators): a `session_share` QR scan (or magic link / SSO / OAuth
   * callback) sets fresh httponly JWT cookies via a plain HTTP redirect,
   * entirely outside this JS runtime's `adopt()`/`restore()` — the freshly
   * loaded SPA has nothing persisted locally to restore, yet a perfectly
   * valid session already exists server-side. The ONLY way to discover it
   * is to actually attempt the refresh call and see whether the browser's
   * cookie jar carries a live refresh-token cookie.
   *
   * BOTH modes are gated by `AuthSessionOptions.bootstrapProbe`
   * (`shouldRunBootstrapProbe()` above) — see that option's doc for the
   * full `"auto"`/`"always"`/`"off"` contract; in short, `"auto"` (the
   * default) only probes when the non-httponly `stapel_auth_hint` cookie
   * signals a cookie-minted session might exist, so a host whose visitor
   * has never signed in pays ZERO network calls on a cold load. That is
   * the whole cost of an anonymous storefront visit, and it used to be two
   * 401s per visit in cookie mode.
   *
   * Routed through `sessionManager.refresh()` (single-flight `doRefresh`) —
   * the SAME path a live 401 retry uses — rather than a bespoke bypass:
   * `doRefresh`/`settleRefreshFailure` above already know a failure while
   * still `"initializing"` (never confirmed authenticated) is NOT a loss
   * (there was nothing to lose) and settle quietly via
   * `markUnauthenticated()`, no `onTeardown`/`onSessionLost`, no "session
   * expired" banner. A successful probe adopts the returned session via the
   * SAME `setTokens()` call a normal refresh uses (`doRefresh`'s success
   * branch) — no separate bearer-mode adoption path to keep in sync.
   *
   * This function itself never throws: `doRefresh` catches and settles on
   * EVERY failure (401, revoked, a raw network/transport error) — a genuine
   * network failure specifically also gets a one-off `console.warn` there
   * (not just "no session"), since it is otherwise indistinguishable from a
   * legitimate "there was never a session" answer.
   */
  async function bootstrapProbe(): Promise<void> {
    // A search without an answer is made again as it was.
    if (startProblem?.reason !== "no_answer" && !shouldRunBootstrapProbe()) {
      // Policy declines (see `shouldRunBootstrapProbe`) — no hint cookie, or
      // `"off"`. Nothing to try; settle definitively, no network call. A hint
      // nobody followed up still leaves the account open.
      unanswered = cookieMode && hasAuthHintCookie();
      sessionManager.markUnauthenticated();
      return;
    }
    // `sessionManager.refresh()` → `doRefresh` above NEVER throws — every
    // failure path (401, revoked, a raw network/transport error) is caught
    // there and settles via `settleRefreshFailure`. The run's `probe` flag tells
    // that function this was a SEARCH for a session rather than a check of
    // one, so a negative answer settles quietly and never tears anything
    // down — even if something else (a host's own /me call) marked the
    // manager authenticated while the probe was in flight.
    await look();
  }

  async function look(): Promise<void> {
    if (run) run.probe = true;
    else searching = true;
    const askedIn = turn;
    // Its renewal has yet to begin: core waits for that of another page, or has let go of it.
    const waits = (): boolean => searching && askedIn === turn && state.user === null && !signedOut;
    const ended = sessionManager.refresh().then(async (found) => {
      // `false` may come before the renewal it is about has ended, or begun. Let go of, it is
      // asked for once more, but not beside a sign-in, whose cookies it could replace.
      const again = !found && waits() && isNobody() && signInsUnderWay(session).size === 0;
      if (found || (again && (await sessionManager.refresh()))) searching = false;
      void heedNote();
    });
    // The screen waits for the other page no longer than for an answer.
    if ((await within(ended.then(() => true), ANSWER_MS)) || !waits()) return ended;
    unanswered = true;
    startProblem = { reason: "no_answer" };
    if (sessionManager.getStatus() === "initializing") sessionManager.markUnauthenticated();
    setState(state);
  }

  function getAccount(): SessionAccount {
    if (state.user !== null) return state.user.is_anonymous ? "guest" : "member";
    // A status set from outside says there is a session, not whose.
    return sessionManager.getStatus() === "unauthenticated" && !unanswered ? "none" : "unknown";
  }

  async function restore(): Promise<void> {
    reportInUrl = takeReportFromUrl() ?? reportInUrl;
    // Its cookies would be found again.
    for (let signOut; (signOut = runningSignOut(session)); ) await signOut;
    const found = notes.load();
    const noted = (found instanceof Promise ? await found : found) !== null;
    // Under a note of this page nothing is renewed while the storage is read.
    if (!noteHere(ownNote)) signedOut = false;
    try {
      await restoreSession(noted);
      // Written by another tab while this one was looking.
      await heedNote();
    } finally {
      reportInUrl = undefined;
    }
  }

  /** The page starts signed out; whoever it was, the sign-out is repeated first. */
  async function restoreSignedOut(note: SignOutNote, stored: PersistedSession | undefined): Promise<void> {
    ownNote = idOf(note);
    kept = note;
    // Another account stays stored until the server has said whose the cookies are.
    if (stored?.user && (note.incomplete || verdictOn(note, whose(stored.user, storedSid(stored))) !== "other"))
      void options.storage?.del(persistKey);
    if (note.incomplete) {
      showSignOut({ reason: "incomplete" });
      // Its cookies went with the answer: any that are there are of a newer session.
      await bootstrapProbe();
      return;
    }
    signedOut = true;
    if (!cookieMode) ownPair = stored?.tokens ?? ownPair;
    // The page of the press was this tab's: nobody else is at it.
    const others = note.begun && !notes.isOwn(note);
    if (note.refused || others) follow(note);
    const before = sessionManager.getStatus();
    // Back from a provider, say: whose page it is comes first.
    if (note.signIn !== undefined) await retrySignOut();
    else if (note.refused || !others) void retrySignOut();
    // Unless the host has marked somebody meanwhile.
    if (state.user === null && sessionManager.getStatus() === before) sessionManager.markUnauthenticated();
  }

  async function restoreSession(noted: boolean): Promise<void> {
    const storage = options.storage;
    const startedAfter = signOuts;
    const startedIn = turn;
    let stored: PersistedSession | undefined;
    if (storage) {
      restoring = true;
      try {
        stored = (await within(storage.get(persistKey), STORAGE_READ_MS)) as
          | PersistedSession
          | undefined;
      } finally {
        restoring = false;
      }
      // Somebody has signed in meanwhile: what was read is of the one before.
      if (startedAfter !== signOuts || (startedIn !== turn && state.user !== null)) return;
    }
    signedOut = false;
    // Read after the wait: another page may have written or settled it meanwhile.
    // Gone from the browser's storage, this page's own still stands.
    const held = notes.read();
    const note = held ?? noteHere(ownNote);
    if (note) {
      // With cookies the stored account may be older than the session: the server is asked.
      // Under a note that is not stored another pair than this page's was stored since:
      // a newcomer's, unless it names the session that was signed out of.
      const verdict = verdictOn(note, whose(stored?.user ?? null, storedSid(stored)));
      const newcomer =
        !cookieMode &&
        (verdict === "other" ||
          (!held && verdict !== "applies" && !!stored?.tokens && stored.tokens.refresh !== ownPair?.refresh));
      if (!newcomer) return restoreSignedOut(note, stored);
      dropNote();
    } else if (noted) stored = undefined;
    if (stored && (stored.tokens !== null || stored.user !== null)) {
      // Bearer mode: tokens are the session (and — `computeStatus`'s
      // invariant — a user must ALSO be known; a stored token pair with no
      // user is never trusted as authenticated, only ever produced by a
      // pre-fix persisted state). Cookie mode: tokens are never persisted
      // (see `persist`), so a stored user IS the optimistic session — the
      // HTTP-only cookies ride the next request, and a dead cookie pair
      // tears the session down via the refresh seam.
      const authenticated = computeStatus(stored.user, stored.tokens) === "authenticated";
      releasedNotice = stored.releasedNotice ?? releasedNotice;
      const kept: unknown = stored.removedCredentials;
      const known = knownCredentials(kept);
      // Empty as stored: dismissed. Nothing documented in it: as if absent.
      // The same kinds read again are the same report: the list is kept.
      if (
        (known.length > 0 || (Array.isArray(kept) && kept.length === 0)) &&
        String(known) !== String(removedCredentials)
      )
        removedCredentials = known;
      const raised = [releasedNotice, removedCredentials];
      if (state.user !== null && state.user.id !== stored.user?.id) newTurn();
      const storedSeen: unknown = stored.seen;
      if (typeof storedSeen === "number") seeAt(storedSeen, stored.seenAt);
      setState({ user: stored.user, tokens: stored.tokens });
      // The renewal under way went with this session's cookies: its refusal is about it.
      if (authenticated && cookieMode && run) run.cold = false;
      if (releasedNotice !== raised[0] || removedCredentials !== raised[1]) persist();
      if (authenticated) {
        if (stored.user?.is_anonymous) {
          sessionManager.markAnonymous();
        } else {
          sessionManager.markAuthenticated();
        }
        return; // a restored session is settled — no need to probe further
      }
    }
    // Nothing (usable) was persisted locally — the ready-gate (`isReady()`/
    // `whenReady()`) must still resolve, or every query hook gated on it
    // hangs forever. Settle for real, via a bootstrap probe in cookie mode.
    await bootstrapProbe();
  }

  const session: AuthSession = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getAccount,
    getAccessToken,
    onAuthRefresh,
    adopt,
    dismissContactReleased,
    dismissCredentialsRemoved,
    setTokens,
    logout,
    retrySignOut: () => retrySignOut(),
    finishSignOut,
    staySignedIn,
    dismissSignOut,
    signInStarts,
    restore,
    getSessionManager: () => sessionManager,
  };
  onNamed.set(session, () => {
    const askedIn = turn;
    return (user) => named(user, askedIn);
  });
  return session;
}
