/**
 * Unsaved editor state, one entry per document, kept in memory so it outlives
 * the editor showing it. The box lives in the host's QueryClient: clearing the
 * cache (sign-out, account switch) drops every draft with the content it was
 * typed over.
 */
import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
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

const EMPTY: EditorState = {
  baseline: null,
  draft: null,
  conflict: null,
  saving: false,
  saveError: null,
};

/** A class instance on purpose: a persisted cache restores it as a plain
 * object, which is discarded rather than trusted. */
class Drafts {
  readonly states = new Map<string, EditorState>();
  readonly listeners = new Set<() => void>();
}

const KEY = ["docs-drafts"] as const;

function draftsOf(queryClient: QueryClient): Drafts {
  const found = queryClient.getQueryData(KEY);
  if (found instanceof Drafts) return found;
  const created = new Drafts();
  queryClient.setQueryDefaults(KEY, { gcTime: Infinity });
  queryClient.setQueryData(KEY, created);
  return created;
}

export interface DocumentDraft {
  readonly state: EditorState;
  /** The latest state, for code that runs after a render. */
  read(): EditorState;
  write(change: (state: EditorState) => EditorState): void;
}

export function useDocumentDraft(documentId: string): DocumentDraft {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => {
      const own = draftsOf(queryClient).listeners;
      own.add(notify);
      const unwatch = queryClient.getQueryCache().subscribe((event) => {
        if (event.type === "removed" && event.query.queryKey[0] === KEY[0]) notify();
      });
      return () => {
        own.delete(notify);
        unwatch();
      };
    },
    [queryClient]
  );
  const snapshot = (): EditorState =>
    draftsOf(queryClient).states.get(documentId) ?? EMPTY;
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  // Bound to the box of this render: a save that outlives a cache clear writes
  // into the dropped box, not into the next account's.
  const drafts = draftsOf(queryClient);
  const read = (): EditorState => drafts.states.get(documentId) ?? EMPTY;
  return {
    state,
    read,
    write: (change) => {
      drafts.states.set(documentId, change(read()));
      for (const notify of drafts.listeners) notify();
    },
  };
}
