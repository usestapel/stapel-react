import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { postsErrorBundleEn } from "./generated/errors.gen.js";

/**
 * posts-react's own translation KEYS. The pair is headless and renders no
 * strings; these are the labels a host's UI asks for through core's i18n
 * engine (`useT`). Backend error codes flow through the SAME contour: a
 * `StapelApiError.code` is already a key, and the bundle below ships English
 * fallbacks for every backend code (generated) and for these keys.
 *
 * Lifecycle STATE labels are not here: they are configuration of a kind and
 * arrive rendered on the wire (`state.label`). Publication STATUSES are a
 * closed enum of the module, so their labels are keys.
 */
export const POSTS_I18N_KEYS = {
  unknownError: "posts.error.unknown",
  statusDraft: "posts.status.draft",
  statusPendingModeration: "posts.status.pending_moderation",
  statusPublished: "posts.status.published",
  statusUnpublished: "posts.status.unpublished",
  statusBlocked: "posts.status.blocked",
  statusDeleted: "posts.status.deleted",
  statusUnknown: "posts.status.unknown",
  stateNone: "posts.state.none",
  attentionOverdue: "posts.attention.overdue",
  attentionWaiting: "posts.attention.waiting",
  attentionOpen: "posts.attention.open",
  attentionClosed: "posts.attention.closed",
  stateConflict: "posts.transition.conflict",
} as const;

export type PostsI18nKey =
  (typeof POSTS_I18N_KEYS)[keyof typeof POSTS_I18N_KEYS];

/**
 * English fallback bundle for posts-react keys + backend error codes. The
 * generated `postsErrorBundleEn` (from stapel-posts' error registry,
 * `pnpm gen:errors`) is spread FIRST so every backend `error.*` key has a
 * fallback.
 */
export const postsI18nBundleEn: I18nDictionary = {
  ...postsErrorBundleEn,

  "posts.error.unknown": "Something went wrong. Please try again.",
  "posts.status.draft": "Draft",
  "posts.status.pending_moderation": "Awaiting approval",
  "posts.status.published": "Published",
  "posts.status.unpublished": "Unpublished",
  "posts.status.blocked": "Blocked",
  "posts.status.deleted": "Deleted",
  "posts.status.unknown": "Unknown status",
  "posts.state.none": "No status",
  "posts.attention.overdue": "Overdue",
  "posts.attention.waiting": "Waiting for pickup",
  "posts.attention.open": "In progress",
  "posts.attention.closed": "Closed",
  "posts.transition.conflict": "The status has changed meanwhile; it is now {state}.",
};

/**
 * Register posts-react's key bundle into a core i18n engine (call once at
 * startup). A later `loadLocale` can layer localized overrides on top.
 */
export function registerPostsI18n(engine: I18nEngine, locale = "en"): void {
  engine.registerBundle(locale, postsI18nBundleEn);
}
