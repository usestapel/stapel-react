/**
 * The files of messages that were sent and are not on the server yet. They are
 * kept with the `QueryClient`, under the key of their message, so an upload
 * belongs to its message and not to the screen it was sent from.
 *
 * `sendBook.ts` lets them go when the message leaves the outbox, whatever took
 * it out: delivered, discarded, another person, `queryClient.clear()`.
 */
import type { QueryClient } from "@tanstack/react-query";
import { StapelApiError, isStapelApiError } from "@stapel/core";
import type { Attachment } from "../api/types.js";
import type { AttachmentUpload } from "../headless/useAttachmentDraft.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { sentFileFacts } from "./attachments.js";

export interface FileToSend {
  readonly file: File;
  /** The registry type it is sent as. */
  readonly type: string;
  /** A voice take: it is sent as `{key, type}`, without the file's name. */
  readonly recording?: boolean;
}

type StoredFile = {
  readonly key: string;
  readonly type: string;
  readonly name?: string;
  readonly bytes?: number;
};

interface HeldFiles {
  readonly files: readonly (FileToSend & { stored: StoredFile | null })[];
  readonly upload: AttachmentUpload;
  /** Object URLs of the pictures, revoked with the entry. */
  readonly previews: readonly string[];
  /** The message itself has gone out at least once and cannot be called back. */
  posted: boolean;
}

interface Shelf {
  readonly held: Map<string, HeldFiles>;
  readonly listeners: Set<() => void>;
}

const shelves = new WeakMap<QueryClient, Shelf>();

function shelfOf(queryClient: QueryClient): Shelf {
  let shelf = shelves.get(queryClient);
  if (shelf === undefined) {
    shelf = { held: new Map(), listeners: new Set() };
    shelves.set(queryClient, shelf);
  }
  return shelf;
}

/** Tells when a message with files goes out. */
export function subscribeHeldFiles(queryClient: QueryClient, listener: () => void): () => void {
  const { listeners } = shelfOf(queryClient);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Is this message waiting for its files, with nothing on the server yet? */
export function isUploading(queryClient: QueryClient, clientMsgId: string | undefined): boolean {
  return shelfOf(queryClient).held.get(clientMsgId ?? "")?.posted === false;
}

/** What a line is drawn with until the server's row is there. */
export function describeFiles(files: readonly FileToSend[]): {
  readonly descriptors: readonly Partial<Attachment>[];
  readonly previews: readonly string[];
} {
  const previews: string[] = [];
  const descriptors = files.map(({ file, type }, index): Partial<Attachment> => {
    let url: string | null = null;
    if (type === "image" || type === "gif") {
      try {
        url = URL.createObjectURL(file);
        previews.push(url);
      } catch {
        // No object URLs here: the line names the picture without showing it.
      }
    }
    return {
      key: `local/${String(index)}`,
      type,
      name: file.name,
      bytes: file.size,
      ...(url === null ? {} : { variants: [{ tier: "original", url }] }),
    };
  });
  return { descriptors, previews };
}

export function holdFiles(
  queryClient: QueryClient,
  clientMsgId: string,
  files: readonly FileToSend[],
  previews: readonly string[],
  upload: AttachmentUpload
): void {
  shelfOf(queryClient).held.set(clientMsgId, {
    files: files.map((item) => ({ ...item, stored: null })),
    upload,
    previews,
    posted: false,
  });
}

export function releaseFiles(queryClient: QueryClient, clientMsgId: string): void {
  const { held } = shelfOf(queryClient);
  for (const url of held.get(clientMsgId)?.previews ?? []) URL.revokeObjectURL(url);
  held.delete(clientMsgId);
}

/** The message goes out: from here on it cannot be called back. */
export function markPosted(queryClient: QueryClient, clientMsgId: string): void {
  const shelf = shelfOf(queryClient);
  const entry = shelf.held.get(clientMsgId);
  if (entry === undefined || entry.posted) return;
  entry.posted = true;
  for (const listener of shelf.listeners) listener();
}

/**
 * Upload what is not stored yet and answer every reference, in the order the
 * files were chosen. What was stored stays stored: another attempt repeats only
 * the rest. `null` when the files are not here (a page reload).
 */
export async function storeFiles(
  queryClient: QueryClient,
  clientMsgId: string,
  signal: AbortSignal
): Promise<readonly StoredFile[] | null> {
  const shelf = shelfOf(queryClient);
  const entry = shelf.held.get(clientMsgId);
  if (entry === undefined) return null;
  const uploads = Promise.allSettled(
    entry.files.map(async (item) => {
      if (item.stored !== null) return;
      const { file, type, recording } = item;
      const { key, descriptor } = await entry.upload({ file, type, signal, onPhase: () => undefined });
      item.stored = { key, type, ...(recording === true ? {} : sentFileFacts(file, descriptor)) };
    })
  );
  // An uploader may not honour the signal; the message does not wait for it.
  const ended = new Promise<readonly PromiseSettledResult<void>[]>((resolve) => {
    signal.addEventListener("abort", () => resolve([]), { once: true });
  });
  const refused = (await Promise.race([uploads, ended])).find((result) => result.status === "rejected");
  if (refused !== undefined) {
    const { reason } = refused as PromiseRejectedResult;
    if (isStapelApiError(reason)) throw reason;
    throw new StapelApiError({ code: CHAT_I18N_KEYS.attachFailed, message: String(reason), status: 0 });
  }
  return entry.files.flatMap((item) => item.stored ?? []);
}
