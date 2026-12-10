/**
 * WHAT A QUOTE SAYS ABOUT ITS ORIGINAL — the one rule behind the quote inside
 * a reply's bubble and the reply strip above the composer, so the two cannot
 * drift: the strip shows exactly what the sent reply will show.
 *
 * A quote is always the author and ONE content line, never the author alone:
 *
 * - the original's text, collapsed to one line;
 * - for a wordless original, the kind with its detail — "Photo", "GIF",
 *   "Video 0:14", "Voice message 0:14", the file's name, the location's title
 *   (or "Location") — and a count family for several attachments;
 * - a picture or a clip also lends a thumbnail (its first one);
 * - a deleted, hidden or moved original says so, and draws nothing of what it
 *   had;
 * - an original this client has not loaded says "Earlier message", and one
 *   proven absent (history paged to its start without it) says it is
 *   unavailable.
 *
 * ── What the wire gives, and what it does not ──────────────────────────────
 *
 * `MessageResponse.reply_to` is the original's id and nothing else: no
 * author, no text, no attachment kind. Everything here is read off the
 * ORIGINAL ROW when this client holds it, which is why "not loaded" is a
 * state of its own rather than a guess.
 */
import type { PluralTranslateFn, TranslateFn } from "@stapel/core";
import type { Attachment, ChatMessage } from "../api/types.js";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import { attachmentClock, attachmentMedium, isAnimated, readAttachments } from "./attachments.js";
import { readLocation } from "./location.js";
import { chatMessageState } from "./messageState.js";

/** Where the original stands, as far as this client can tell. */
export type ChatQuoteState =
  | "visible"
  | "deleted"
  | "hidden"
  | "moved"
  /** Not in the loaded history (it may still be further back). */
  | "unloaded"
  /** Proven absent: the whole history was paged without it. */
  | "gone";

/** What a wordless original is, for its label. */
export type ChatQuoteKind =
  | "photo"
  | "gif"
  | "video"
  | "voice"
  | "file"
  | "location"
  /** Several attachments, all pictures. */
  | "photos"
  /** Several attachments, all clips. */
  | "videos"
  /** Several attachments, all documents. */
  | "files"
  /** Several attachments of mixed kinds. */
  | "attachments";

/** The facts a quote draws, before any wording. */
export interface ChatQuote {
  readonly state: ChatQuoteState;
  /** The original's author, when the row is loaded. */
  readonly senderId: string | null;
  /** The original's text on one line; `""` when it has none or is not visible. */
  readonly text: string;
  /** For a visible original with attachments; `null` otherwise. */
  readonly kind: ChatQuoteKind | null;
  /** How many attachments the original carries (0 when not visible). */
  readonly count: number;
  /** A voice message's or a clip's length; `null` when unmeasured or not one. */
  readonly durationMs: number | null;
  /** A document's name or a location's title. */
  readonly name: string | null;
  /** The first picture or clip, to draw a thumbnail of. */
  readonly thumbnail: Attachment | null;
}

/** The quote's content line, worded. */
export interface ChatQuoteLine {
  readonly label: string;
  /** A secondary detail drawn after the label (a length); `null` for none. */
  readonly detail: string | null;
}

const PLURAL_KIND: Readonly<Record<string, ChatQuoteKind>> = {
  image: "photos",
  video: "videos",
  file: "files",
};

function singleKind(attachment: Attachment): ChatQuoteKind {
  switch (attachmentMedium(attachment)) {
    case "image":
      return isAnimated(attachment) ? "gif" : "photo";
    case "video":
      return "video";
    case "audio":
      return "voice";
    case "location":
      return "location";
    case "file":
      return "file";
  }
}

/**
 * The quote of `original`.
 *
 * `original` is the loaded row, or `undefined`/`null` when this client does
 * not hold it; `gone` marks an id the history was paged to its start for.
 */
export function chatQuote(
  original: ChatMessage | null | undefined,
  options: { readonly gone?: boolean } = {}
): ChatQuote {
  const empty = {
    senderId: null,
    text: "",
    kind: null,
    count: 0,
    durationMs: null,
    name: null,
    thumbnail: null,
  };
  if (original === null || original === undefined) {
    return { ...empty, state: options.gone === true ? "gone" : "unloaded" };
  }
  const senderId = original.sender_id ?? null;
  const state = chatMessageState(original);
  if (state !== "visible") return { ...empty, senderId, state };

  const attachments = readAttachments(original);
  const text = original.body.replace(/\s+/g, " ").trim();
  const first = attachments[0];
  if (first === undefined) return { ...empty, senderId, state, text };

  const media = attachments.map(attachmentMedium);
  const thumbnail =
    attachments.find((item) => {
      const medium = attachmentMedium(item);
      return medium === "image" || medium === "video";
    }) ?? null;
  let kind: ChatQuoteKind;
  if (attachments.length === 1) {
    kind = singleKind(first);
  } else {
    const same = media.every((medium) => medium === media[0]);
    kind = (same ? PLURAL_KIND[media[0] ?? ""] : undefined) ?? "attachments";
  }
  const location = kind === "location" ? readLocation(first) : null;
  const name =
    kind === "file"
      ? first.name != null && first.name !== ""
        ? first.name
        : null
      : (location?.title ?? null);
  const durationMs =
    (kind === "voice" || kind === "video") && typeof first.duration_ms === "number"
      ? first.duration_ms
      : null;
  return {
    state,
    senderId,
    text,
    kind,
    count: attachments.length,
    durationMs,
    name,
    thumbnail,
  };
}

const STATE_KEY: Readonly<Record<Exclude<ChatQuoteState, "visible">, string>> = {
  deleted: CHAT_I18N_KEYS.messageDeleted,
  hidden: CHAT_I18N_KEYS.listPreviewHidden,
  moved: CHAT_I18N_KEYS.messageMoved,
  unloaded: CHAT_I18N_KEYS.messageQuoteMissing,
  gone: CHAT_I18N_KEYS.quoteGone,
};

const KIND_KEY: Readonly<Record<ChatQuoteKind, string>> = {
  photo: CHAT_I18N_KEYS.quotePhoto,
  gif: CHAT_I18N_KEYS.quoteGif,
  video: CHAT_I18N_KEYS.quoteVideo,
  voice: CHAT_I18N_KEYS.quoteVoice,
  file: CHAT_I18N_KEYS.quoteFile,
  location: CHAT_I18N_KEYS.quoteLocation,
  photos: CHAT_I18N_KEYS.quotePhotos,
  videos: CHAT_I18N_KEYS.quoteVideos,
  files: CHAT_I18N_KEYS.quoteFiles,
  attachments: CHAT_I18N_KEYS.quoteAttachments,
};

const COUNTED: ReadonlySet<ChatQuoteKind> = new Set(["photos", "videos", "files", "attachments"]);

/**
 * The content line of `quote`, localized: the text when the original has
 * words, otherwise the kind (with its name, or its length as the detail).
 */
export function chatQuoteLine(
  quote: ChatQuote,
  t: TranslateFn,
  tPlural: PluralTranslateFn
): ChatQuoteLine {
  if (quote.state !== "visible") return { label: t(STATE_KEY[quote.state]), detail: null };
  if (quote.text !== "") return { label: quote.text, detail: null };
  if (quote.kind === null) return { label: t(CHAT_I18N_KEYS.messageQuoteMissing), detail: null };
  if (COUNTED.has(quote.kind)) {
    return { label: tPlural(KIND_KEY[quote.kind], { count: quote.count }), detail: null };
  }
  return {
    label: quote.name ?? t(KIND_KEY[quote.kind]),
    detail: attachmentClock(quote.durationMs),
  };
}
