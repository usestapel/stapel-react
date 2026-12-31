/**
 * Unsaved editor state. A mounted editor owns its text; when it leaves a
 * document with something unsaved, the text waits here for the next editor of
 * that document, if the access token names the person. Held beside the `QueryClient`, in memory only: never in the
 * query cache, which hosts persist. Everything goes when the session ends.
 */
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { getActiveSessionManager, getAuthSeam } from "@stapel/core";
import type { SessionManager, StapelApiError } from "@stapel/core";
import type { SaveConflict } from "../api/types.js";

export interface EditorBaseline {
  readonly text: string;
  readonly seq: number | null;
}

export interface EditorState {
  /** The text `draft` was typed over; its `seq` is the save's `If-Match`. */
  readonly baseline: EditorBaseline | null;
  readonly draft: string | null;
  readonly conflict: SaveConflict | null;
  readonly saving: boolean;
  readonly saveError: StapelApiError | null;
}

/** One editor's state. The object itself moves from the editor that leaves to
 * the one that opens, so a save under way reaches whoever holds it. */
interface Draft {
  readonly id: number;
  state: EditorState;
  held: boolean;
  notify: (() => void) | null;
}

/** One person's uninterrupted session, compared by identity. */
export interface DocsSession {
  /** Nobody has signed in since the one before ended. */
  readonly signedOut: boolean;
}

/** What is kept between two points at which everything is forgotten. */
export interface Stay {
  readonly id: number;
  readonly session: DocsSession;
  /** Text no mounted editor holds, by document id. */
  readonly left: Map<string, Draft>;
}

interface Book {
  stay: Stay;
  manager: SessionManager | null;
  /** The user id the access token names, once one has. */
  person: string | null;
  readonly listeners: Set<() => void>;
}

const books = new WeakMap<QueryClient, Book>();
let ids = 0;

const newStay = (session: DocsSession): Stay => ({
  id: (ids += 1),
  session,
  left: new Map(),
});

/** Holds no data, so it is neither persisted nor fetched: its removal is how
 * `queryClient.clear()` is noticed. */
const MARKER = ["docs-drafts"] as const;

function renew(book: Book, session: DocsSession): void {
  book.stay = newStay(session);
  // May run inside a render, where nobody else can be updated.
  queueMicrotask(() => {
    book.listeners.forEach((notify) => {
      notify();
    });
  });
}

/**
 * The user id the current access token names; `null` when the package cannot
 * tell who the person is: no token (cookie mode), one that is not a readable
 * JWT, or one that has to be waited for. What outlives an editor (text kept for
 * a reopening, edits sent on leaving) works only where this answers.
 */
export function knownPerson(): string | null {
  try {
    const { user_id: id, sub } = JSON.parse(
      atob(String(getAuthSeam()?.getToken()).split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "")
    ) as { user_id?: unknown; sub?: unknown };
    return String(id ?? sub ?? "") || null;
  } catch {
    return null;
  }
}

function watch(book: Book, manager: SessionManager): void {
  let before = manager.getStatus();
  const end = (signedOut: boolean): void => {
    if (book.manager === manager) renew(book, { signedOut });
  };
  manager.registerLogoutHook(() => {
    end(true);
  });
  // Also a guest who signs in: that may be anybody.
  manager.subscribe((status) => {
    const signedOut = status === "unauthenticated";
    // The hook above has already ended the one that is signed out.
    if (before !== "initializing" && !(signedOut && book.stay.session.signedOut)) {
      end(signedOut);
    }
    before = status;
  });
}

function bookOf(queryClient: QueryClient): Book {
  let book = books.get(queryClient);
  if (book === undefined) {
    const created: Book = {
      stay: newStay({ signedOut: false }),
      manager: null,
      person: null,
      listeners: new Set(),
    };
    books.set(queryClient, (book = created));
    queryClient.getQueryCache().subscribe(({ type, query }) => {
      if (type === "removed" && query.queryKey[0] === MARKER[0]) {
        renew(created, created.stay.session);
      }
    });
  }
  // What announces itself to nobody: a session manager put in place later, and
  // a token that names another person.
  const manager = getActiveSessionManager() ?? book.manager;
  const person = knownPerson() ?? book.person;
  if ((book.manager ?? manager) !== manager || (book.person ?? person) !== person) {
    renew(book, { signedOut: false });
  }
  if (manager !== null && book.manager !== manager) watch(book, manager);
  book.manager = manager;
  book.person = person;
  return book;
}

/** The current stay: a different object once everything has been forgotten. */
export const stayOf = (queryClient: QueryClient): Stay => bookOf(queryClient).stay;

export function useStay(): Stay {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => {
      const { listeners } = bookOf(queryClient);
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    [queryClient]
  );
  const snapshot = (): Stay => stayOf(queryClient);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const EMPTY: EditorState = {
  baseline: null,
  draft: null,
  conflict: null,
  saving: false,
  saveError: null,
};

const isUnsaved = ({ state }: Draft): boolean => state.draft !== null || state.saving;

const newDraft = (): Draft => ({
  id: (ids += 1),
  state: EMPTY,
  held: false,
  notify: null,
});

export interface OwnDraft {
  /** `state` is always the latest; `id` changes when the editor takes over
   * another text. */
  readonly own: { readonly id: number; readonly state: EditorState };
  write(change: (state: EditorState) => EditorState): void;
}

/** What was left of this document, for a person the package can tell. */
const leftFor = ({ left }: Stay, documentId: string): Draft | undefined =>
  knownPerson() === null ? undefined : left.get(documentId);

/** The text of one mounted editor: what was left of this document, or a new
 * one. `stay` and `documentId` must not change over the caller's life. */
export function useOwnDraft(stay: Stay, documentId: string): OwnDraft {
  const queryClient = useQueryClient();
  const { left } = stay;
  const [own, setOwn] = useState(() => leftFor(stay, documentId) ?? newDraft());
  const [, render] = useState(own.state);

  useLayoutEffect(() => {
    queryClient
      .getQueryCache()
      .build(queryClient, { queryKey: MARKER, gcTime: Infinity });
    // The editor before may have left in this very commit, or another one
    // opening with us may have been first to take what was left.
    const waiting = leftFor(stay, documentId);
    if (waiting === undefined ? own.held : waiting !== own) {
      setOwn(waiting ?? newDraft());
      return undefined;
    }
    // What was not given back stays for who it was kept for.
    if (left.get(documentId) === own) left.delete(documentId);
    own.held = true;
    own.notify = () => {
      render(own.state);
    };
    own.notify();
    return () => {
      own.held = false;
      own.notify = null;
      if (isUnsaved(own) && knownPerson() !== null) left.set(documentId, own);
    };
  }, [queryClient, stay, left, documentId, own]);

  return {
    own,
    write: (change) => {
      own.state = change(own.state);
      own.notify?.();
      if (left.get(documentId) === own && !isUnsaved(own)) left.delete(documentId);
    },
  };
}
