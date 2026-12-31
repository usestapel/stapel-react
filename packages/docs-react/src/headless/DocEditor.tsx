import { Fragment, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toStapelApiError } from "@stapel/core";
import type { StapelApiError } from "@stapel/core";
import type { SaveConflict } from "../api/types.js";
import { useDocsApi } from "../model/context.js";
import { useDocumentContent } from "../model/queries.js";
import { useSaveContent } from "../model/mutations.js";
import { docsQueryKeys } from "../model/queryKeys.js";
import { stayOf, useOwnDraft, useStay } from "../model/drafts.js";
import type { EditorBaseline, EditorState, Stay } from "../model/drafts.js";

/** Render-prop bag for {@link DocEditor} — also what every registered editor
 * component receives (see `registerDocEditor`). */
export interface DocEditorBag {
  readonly documentId: string;
  /** The text being edited (the draft when dirty, else the loaded content). */
  readonly value: string;
  /** Replace the draft (marks the editor dirty until saved). */
  setValue(next: string): void;
  /**
   * Snapshot save at the loaded head (`PUT …/content` with `If-Match`). No-op
   * while the content has not loaded. On refusal the bag's `conflict` fills
   * instead of an error throwing — render it and offer {@link overrideSave}.
   */
  save(): void;
  /**
   * Resolve a conflict by force: re-reads the CURRENT head sequence and saves
   * this editor's value at it — the override lands as a new revision at the
   * new head (the other author's save stays in history; nothing is lost).
   */
  overrideSave(): void;
  /** The draft differs from the loaded/saved baseline. */
  readonly dirty: boolean;
  /** The content read is loading (no baseline yet). */
  readonly isLoading: boolean;
  readonly isSaving: boolean;
  /** The last save was refused (409/412) — `{headSeq, savedBy, savedAt}`,
   * `null` fields when the refusal carried no body (bare 412). */
  readonly conflict: SaveConflict | null;
  /** The head sequence the next {@link save} sends as `If-Match` (`null`
   * until loaded, or if the backend omitted the seq header — then only
   * {@link overrideSave} can save). */
  readonly headSeq: number | null;
  readonly isError: boolean;
  /** Content-read or save failure (a localizable `StapelApiError`), else null. */
  readonly error: StapelApiError | null;
  /** Re-read the content (drops nothing: the dirty draft is kept). */
  reload(): void;
}

/**
 * Headless document editor — renderless wrapper over content-load + snapshot
 * save with the If-Match discipline (frontend-standard §2: zero visual
 * opinion). Hands a {@link DocEditorBag} to `children` — usually the editor
 * component resolved from the registry for the document's `editor_hint`:
 *
 * ```tsx
 * const Editor = resolveDocEditor(doc.editor_hint);
 * <DocEditor documentId={doc.id}>
 *   {(bag) => (Editor ? <Editor bag={bag} /> : <a href={…}>{t(key)}</a>)}
 * </DocEditor>
 * ```
 *
 * Save discipline: the loaded content carries `head_seq`; `save()` PUTs the
 * whole snapshot with `If-Match: <head_seq>`. A 409 (someone saved past us)
 * or 412 becomes the bag's `conflict` state — typed data, not an exception —
 * and `overrideSave()` re-reads the fresh head and lands this editor's value
 * as a new revision on top of it.
 *
 * Everything under this component belongs to one document: a new `documentId`
 * remounts `children`. The editor owns its text while it is mounted, so two
 * editors of one document do not share it. Where the access token is a JWT
 * that names the user, unsaved text it leaves behind is kept in memory and
 * shown again when that document is opened again; otherwise (cookie mode, an
 * opaque or async token) the document opens with the server's text. A save
 * under way finishes for its own document. All of it, mounted editors
 * included, is dropped when the session ends (sign-out, a lost session, a
 * guest or another account signing in), on `queryClient.clear()` and on a
 * page reload.
 */
export function DocEditor(props: {
  documentId: string;
  children: (bag: DocEditorBag) => ReactNode;
}): ReactNode {
  // The key is what keeps an editor's own state (undo history, a parsed table,
  // a seeded engine) from following the person into another document.
  const stay = useStay();
  return (
    <DocumentEditor
      key={`${String(stay.id)}:${props.documentId}`}
      stay={stay}
      {...props}
    />
  );
}

/** The state as it stands over the latest content read. A clean editor follows
 * the read; a draft stays on the text it was typed over, so a save over
 * somebody else's newer text is a conflict rather than a silent overwrite. */
function adopt(state: EditorState, read: EditorBaseline | null): EditorState {
  if (read === null) return state;
  const { baseline, draft } = state;
  if (draft === null || baseline === null) return { ...state, baseline: read };
  if (draft === read.text && !state.saving) {
    return { ...state, baseline: read, draft: null };
  }
  return read.text === baseline.text ? { ...state, baseline: read } : state;
}

function DocumentEditor(props: {
  stay: Stay;
  documentId: string;
  children: (bag: DocEditorBag) => ReactNode;
}): ReactNode {
  const api = useDocsApi();
  const queryClient = useQueryClient();
  const contentQuery = useDocumentContent(props.documentId);
  const saveMutation = useSaveContent(props.documentId);
  const { own, write } = useOwnDraft(props.stay, props.documentId);

  const data = contentQuery.data;
  const read =
    data === undefined ? null : { text: data.text, seq: data.headSeq };
  const current = adopt(own.state, read);
  const { baseline, draft, conflict } = current;

  // For callbacks a host keeps from an earlier render.
  const latestRead = useRef(read);
  useLayoutEffect(() => {
    latestRead.current = read;
  });
  /** False once the session this text was typed in is over. */
  const ours = (): boolean => stayOf(queryClient) === props.stay;

  // A draft the server caught up with is dropped for good, so a later read
  // cannot bring it back.
  const settled = draft === null && own.state.draft !== null;
  useLayoutEffect(() => {
    if (settled) write((state) => adopt(state, read));
  });

  const value = draft ?? baseline?.text ?? "";
  const contentType = data?.mimeType ?? null;

  async function runSave(override: boolean): Promise<void> {
    if (own.state.saving) return;
    write((state) => ({
      ...adopt(state, latestRead.current),
      saving: true,
      saveError: null,
    }));
    try {
      const { draft: typed, baseline: over } = own.state;
      const body = typed ?? over?.text ?? "";
      // An override re-reads the CURRENT head, so the save is an informed one
      // and lands as a new revision (nothing leaves history).
      const ifMatchSeq =
        override || over?.seq == null
          ? (await api.getDocument(props.documentId)).head_seq
          : over.seq;
      if (!ours()) return;
      const result = await saveMutation.mutateAsync({
        body,
        ifMatchSeq,
        ...(contentType !== null ? { contentType } : {}),
      });
      if (result.status !== "saved") {
        write((state) => ({
          ...state,
          saving: false,
          conflict: result.conflict,
        }));
        return;
      }
      // The cached read would otherwise still hold the text before this save
      // when the document is opened again.
      if (ours()) {
        queryClient.setQueryData(
          docsQueryKeys.content(props.documentId),
          (cached: typeof data) =>
            cached && { ...cached, text: body, headSeq: result.headSeq }
        );
      }
      write((state) => ({
        ...state,
        saving: false,
        conflict: null,
        baseline: { text: body, seq: result.headSeq },
        // Text typed while the save was under way stays a draft.
        draft: state.draft === body ? null : state.draft,
      }));
    } catch (thrown) {
      write((state) => ({
        ...state,
        saving: false,
        saveError: toStapelApiError(thrown),
      }));
    }
  }

  const bag: DocEditorBag = {
    documentId: props.documentId,
    value,
    setValue: (next) => {
      write((state) => {
        const latest = adopt(state, latestRead.current);
        const unchanged = !latest.saving && next === latest.baseline?.text;
        return { ...latest, draft: unchanged ? null : next };
      });
    },
    save: () => {
      if (baseline?.seq == null) return;
      void runSave(false);
    },
    overrideSave: () => {
      void runSave(true);
    },
    dirty: draft !== null && draft !== (baseline?.text ?? ""),
    isLoading: contentQuery.isLoading,
    isSaving: current.saving,
    conflict,
    headSeq: baseline?.seq ?? null,
    isError: contentQuery.isError || current.saveError !== null,
    error: contentQuery.error ?? current.saveError,
    reload: () => {
      void contentQuery.refetch();
    },
  };
  return <Fragment key={own.id}>{props.children(bag)}</Fragment>;
}
