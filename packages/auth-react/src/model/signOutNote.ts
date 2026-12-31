/**
 * The note of a sign-out the server has yet to confirm, and what a page that finds
 * one does. Every application of the origin reads and writes it, whatever it is
 * built with: MODULE.md, "The shared note". It holds no credentials.
 */
import { StapelApiError } from "@stapel/core";
import type { PersistStorage } from "@stapel/core";
import type { AuthApi } from "../api/authApi.js";
import type { AuthTokens, StapelUser } from "../api/types.js";
import type { SignOutAnswer } from "./signOut.js";
import { within } from "./signOut.js";

/** As it is stored. Fields of another writer are kept: change it by a spread only. */
export interface SignOutNote {
  /** Whose session it was; `null`: the page did not know. */
  readonly account: string | null;
  /** When it was pressed, by the server's clock. */
  readonly at: number;
  /** `at` is by this device's clock: not to be compared with a time of the server. */
  readonly device?: boolean | undefined;
  readonly id?: string | undefined;
  /** The id of the session. */
  readonly sid?: string | undefined;
  /** This device's clock: when a sign-in was last begun here that nothing has settled. */
  readonly signIn?: number | undefined;
  /** This device's clock: when a renewal that is reckoned with was sent. */
  readonly renewal?: number | undefined;
  /** The page of the press is still at it. */
  readonly begun?: boolean | undefined;
  readonly incomplete?: boolean | undefined;
  readonly refused?: boolean | undefined;
}

export const SIGN_OUT_KEY = "stapel.sign-out";

/** What tells a note from another one. */
export const idOf = ({ id, account, at }: SignOutNote): string => id ?? `${String(account)} ${at}`;

export function stateOf(note: SignOutNote): "incomplete" | "refused" | "begun" | "unconfirmed" {
  if (note.incomplete === true) return "incomplete";
  if (note.refused === true) return "refused";
  return note.begun === true ? "begun" : "unconfirmed";
}

/** The session that is there, as far as it is known; `created_at` in ms. */
export interface CurrentSession {
  readonly account: string | null;
  readonly sid: string | null;
  readonly created_at: number | null;
}

/**
 * Is the note about this session? `other`: it is void. `unknown`: it cannot be told,
 * and nothing is sent unless the person says so.
 */
export function verdictOn(
  note: SignOutNote | null,
  current: CurrentSession | null
): "applies" | "other" | "unknown" | "unreadable" {
  if (note === null) return "unreadable";
  if (current === null) return "applies";
  if (note.sid && current.sid) return note.sid === current.sid ? "applies" : "other";
  if (note.account !== null && current.account !== null && note.account !== current.account) return "other";
  if (note.device === true || current.created_at === null) return "unknown";
  return current.created_at > note.at ? "other" : "applies";
}

/** No session outlives it. */
const TOO_OLD_MS = 90 * 24 * 3_600_000;
/** A sign-in begun this recently may be about to set its cookies. */
const SIGN_IN_FRESH_MS = 5 * 60_000;
/** How long an unanswered renewal is reckoned with: its tab may be closed, or the server have rotated by it. */
export const RENEWAL_LIVES_MS = 120_000;
const ANSWER_MS = 15_000;

export interface SignOutNotes {
  readonly key: string;
  /** The note as it is stored at this moment; another tab may have changed it. */
  read(): SignOutNote | null;
  /** The same at a start: a promise where the storage can only be asked. */
  load(): SignOutNote | null | Promise<SignOutNote | null>;
  /** Stored before it returns, where the browser has `localStorage`. */
  write(note: SignOutNote | null): void;
  /** The note with this id was written in this browser tab: a reload of the page finds it so. */
  claim(id: string): void;
  isOwn(note: SignOutNote): boolean;
  /**
   * Another tab wrote one, or removed it; also called when the page is shown again. One
   * that is written and removed at once is told too, though `read()` finds none.
   * `removed`: another tab has removed this one, not the whole storage.
   */
  onWritten(listener: (note: SignOutNote | null, removed: boolean) => void): void;
  /**
   * The renewals without an answer, of every tab: each can still set live cookies.
   * One counts for `RENEWAL_LIVES_MS` at the most.
   */
  readonly renewals: {
    add(id: string): void;
    remove(id: string): void;
    /** The time until none is out, other than `but`; 0: none is. */
    out(but?: string): number;
    /** Once none is out. */
    none(): Promise<void>;
  };
}

/** A sign-in has begun since, in some tab, and nobody knows yet what came of it. */
export function signInBegun(note: SignOutNote): boolean {
  return note.signIn !== undefined && Math.abs(Date.now() - note.signIn) < SIGN_IN_FRESH_MS;
}

function parse(value: unknown): SignOutNote | null {
  try {
    const note = (typeof value === "string" ? JSON.parse(value) : value) as SignOutNote | null | undefined;
    if (typeof note?.at !== "number" || (note.account !== null && typeof note.account !== "string")) return null;
    if (Math.abs(Date.now() - note.at) >= TOO_OLD_MS) return null;
    // An id that is no string names nothing: as if absent.
    const named = (id: unknown): string | undefined => (typeof id === "string" ? id : undefined);
    return { ...note, id: named(note.id), sid: named(note.sid) };
  } catch {
    return null;
  }
}

export function createSignOutNotes(key: string, storage: PersistStorage | undefined): SignOutNotes {
  let local: Storage | undefined;
  try {
    // eslint-disable-next-line stapel/no-raw-storage -- written in the task of the press, holds no secret, and is to outlive the wipe of a sign-out
    local = globalThis.localStorage;
    local.setItem(`${key}:try`, "");
    local.removeItem(`${key}:try`);
  } catch {
    local = undefined;
  }
  let tab: Storage | undefined;
  try {
    // eslint-disable-next-line stapel/no-raw-storage -- the random id of the note, for the next page of this tab only
    tab = globalThis.sessionStorage;
  } catch {
    // The next page waits as for a note of another tab.
  }
  const ownKey = `${key}.own`;
  const inTab = <T,>(run: (storage: Storage) => T): T | undefined => {
    try {
      return tab && run(tab);
    } catch {
      return undefined;
    }
  };
  const disown = (): void => inTab((own) => own.removeItem(ownKey));
  /** For a device without `localStorage`. */
  let memory: SignOutNote | null = null;
  /** One key for each renewal: tabs that rewrite one value lose entries. */
  const prefix = `${key}.renewals.`;
  /** Those of this page: a host may clear the storage. */
  const here = new Map<string, number>();
  const waiting = new Set<() => void>();
  const lookAgain = (): void => {
    for (const look of waiting) look();
  };
  /** The time one has left. */
  const left = (since: number): number =>
    since <= Date.now() ? Math.max(0, since + RENEWAL_LIVES_MS - Date.now()) : 0;
  const out = (but?: string): number => {
    let longest = 0;
    for (const [id, since] of here) if (id !== but) longest = Math.max(longest, left(since));
    try {
      const keys = Array.from({ length: local?.length ?? 0 }, (_, index) => local?.key(index) ?? "");
      for (const stored of keys) {
        if (!stored.startsWith(prefix)) continue;
        const time = left(Number(local?.getItem(stored) ?? NaN));
        if (time === 0) local?.removeItem(stored);
        else if (stored !== prefix + String(but)) longest = Math.max(longest, time);
      }
    } catch {
      // Unreadable: none.
    }
    return longest;
  };
  const read = (): SignOutNote | null => (local ? parse(local.getItem(key)) : memory);
  return {
    key,
    read,
    load: () => {
      if (local || !storage || memory !== null) return read();
      return within(Promise.resolve(storage.get(key)), ANSWER_MS).then(
        (stored) => (memory ??= parse(stored)),
        () => memory
      );
    },
    write: (note) => {
      memory = note;
      if (!note) disown();
      try {
        if (!local) void (note ? storage?.set(key, note) : storage?.del(key))?.catch(() => undefined);
        else if (note) local.setItem(key, JSON.stringify(note));
        else local.removeItem(key);
      } catch {
        // A full storage: this page alone knows.
        local = undefined;
      }
    },
    claim: (id) => inTab((own) => own.setItem(ownKey, id)),
    isOwn: (note) => inTab((own) => own.getItem(ownKey)) === idOf(note),
    onWritten: (listener) => {
      if (!local || typeof window === "undefined") return;
      const look = (heard?: string | null, removed = false): void => {
        const note = read();
        if (!note) disown();
        listener(note ?? parse(heard), removed);
        lookAgain();
      };
      window.addEventListener("storage", (event) => {
        // No key: all of it was cleared.
        if (event.key === null || event.key === key) look(event.newValue, event.key === key);
        else if (event.key.startsWith(prefix)) lookAgain();
      });
      // A page kept by the browser, or one in the background, may have been told nothing.
      window.addEventListener("pageshow", () => look());
      document.addEventListener("visibilitychange", () => look());
    },
    renewals: {
      add: (id) => {
        here.set(id, Date.now());
        try {
          local?.setItem(prefix + id, String(Date.now()));
        } catch {
          // This page alone knows.
        }
      },
      remove: (id) => {
        here.delete(id);
        try {
          local?.removeItem(prefix + id);
        } catch {
          // It runs out by itself.
        }
        lookAgain();
      },
      out,
      none: () =>
        new Promise((resolve) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const look = (): void => {
            clearTimeout(timer);
            const time = out();
            if (time > 0) timer = setTimeout(look, time);
            else {
              waiting.delete(look);
              resolve();
            }
          };
          waiting.add(look);
          look();
        }),
    },
  };
}

/** What an access token states. Nobody is let in by it. */
function claimsOf(tokens: AuthTokens | null): { readonly sid?: unknown; readonly user_id?: unknown } {
  try {
    const claims = (tokens?.access.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    return { ...(JSON.parse(atob(claims)) as object) };
  } catch {
    return {};
  }
}

/** The session a token pair is of. */
export function sessionOf(user: StapelUser | null, tokens: AuthTokens | null): string | undefined {
  if (user?.session_id) return user.session_id;
  const { sid } = claimsOf(tokens);
  return typeof sid === "string" ? sid : undefined;
}

/** Does the pair itself say that it is of this account? */
export const isOf = (account: string, tokens: AuthTokens): boolean => claimsOf(tokens).user_id === account;

/**
 * What became of the sign-out:
 *  - `ended`: the server has confirmed it;
 *  - `over`: the cookies are of no session any more;
 *  - `newer`: the cookies are of a session begun since;
 *  - `overtaken`: a sign-in has begun here meanwhile, nothing more is sent;
 *  - `no_answer`, and `unknown`: answered, but not whose session it is;
 *  - `refused`, `incomplete`: the server said so, here or before.
 */
export type CheckResult = SignOutAnswer | "over" | "overtaken" | "unknown";

export interface CheckDeps {
  /** Without the renewal of a refused request. */
  readonly api: AuthApi;
  /** Nobody is signed in here and the note is as it was. */
  readonly stands: () => boolean;
  /** The one renewal request there is, sent or joined. */
  readonly renew: () => Promise<AuthTokens>;
  /** Sends the sign-out by the cookies. */
  readonly end: (session: string | undefined) => Promise<SignOutAnswer>;
  /** Sign-ins wait for a request whose answer changes the cookies. */
  readonly hold: (request: Promise<unknown>) => void;
}

// eslint-disable-next-line stapel/no-adhoc-401 -- asked of a session that nobody is signed in with: there is nothing to renew or to lose
export const refused = (error: unknown): boolean => error instanceof StapelApiError && error.status === 401;

/**
 * After a 200: a page cannot see whether the cookies went along with the request,
 * so it counts once `me/` names nobody, or another session. Never rejects.
 */
export async function askEnded(note: SignOutNote, api: AuthApi, stands: () => boolean): Promise<SignOutAnswer | "overtaken"> {
  try {
    const user = await within(api.me(), ANSWER_MS);
    if (!stands()) return "overtaken";
    const found = user && { account: user.id, sid: user.session_id ?? null, created_at: null };
    return found && verdictOn(note, found) === "other" ? "newer" : "no_answer";
  } catch (error) {
    if (!stands()) return "overtaken";
    return refused(error) ? "ended" : "no_answer";
  }
}

/**
 * Whose session the cookies are of, and the sign-out once that is certain: never of
 * one begun after the note, by another person or by the same one. `sure`: the person
 * has said that the session that is here is to end, a sign-in begun or not. A refused
 * one is not sent again.
 *
 * The page of the press may have named an earlier session of the account than the one
 * its cookies were of. So another `sid` alone does not void the note here: if that
 * session was there at the press, or nothing tells since when it is, the person is asked.
 */
export async function repeatSignOut(
  note: SignOutNote,
  { api, stands, renew, end, hold }: CheckDeps,
  sure = false
): Promise<CheckResult> {
  const ask = async <T>(request: Promise<T>): Promise<T> => {
    const answer = await within(request, ANSWER_MS);
    if (answer === undefined) throw new Error("no answer");
    return answer;
  };
  const send = async (session?: string): Promise<CheckResult> => {
    // The answer to a sign-out removes the cookies, whosever they are by then.
    if (!sure && signInBegun(note)) return "no_answer";
    const answer = within(end(session), ANSWER_MS).then((said) =>
      said === "ended" ? askEnded(note, api, stands) : (said ?? "no_answer")
    );
    hold(answer);
    return answer;
  };
  try {
    let user: StapelUser;
    try {
      user = await ask(api.me());
    } catch (error) {
      if (!refused(error)) throw error;
      if (!stands()) return "overtaken";
      // The access token may have run out. The pair is for this question only.
      const renewal = renew();
      hold(renewal.catch(() => undefined));
      try {
        await ask(renewal);
      } catch (failure) {
        return refused(failure) ? "over" : "no_answer";
      }
      if (!stands()) return "overtaken";
      user = await ask(api.me());
    }
    if (!stands()) return "overtaken";
    const known = { account: user.id, sid: user.session_id ?? null, created_at: null };
    const timeTells = !note.device && (note.account ?? user.id) === user.id;
    let verdict = verdictOn(note, known);
    if (verdict === "unknown" || (verdict === "other" && timeTells)) {
      const row = await ask(api.sessions())
        .then((rows) => rows.find((session) => session.is_current))
        .catch(() => undefined);
      if (!stands()) return "overtaken";
      const begun = Date.parse(row?.created_at ?? "");
      verdict = verdictOn(note, {
        ...known,
        sid: known.sid ?? row?.id ?? null,
        created_at: Number.isNaN(begun) ? null : begun,
      });
      if (verdict === "other" && timeTells && !(begun > note.at)) verdict = "unknown";
    }
    if (verdict === "other") return "newer";
    if (note.refused) return "refused";
    return verdict === "unknown" && !sure ? "unknown" : await send(user.session_id);
  } catch (error) {
    if (!(error instanceof StapelApiError) || error.status >= 500 || error.status === 429) return "no_answer";
    if (!stands()) return "overtaken";
    if (note.refused) return "refused";
    return sure ? send() : "unknown";
  }
}
