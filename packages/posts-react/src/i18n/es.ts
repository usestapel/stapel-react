import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { postsI18nBundleEn } from "./keys.js";
import { postsErrorBundleEs } from "./generated/errors.es.gen.js";

export { postsErrorBundleEs } from "./generated/errors.es.gen.js";

/**
 * Spanish bundle for posts-react — the `@stapel/posts-react/i18n/es` subpath,
 * opt-in: the main entry does not import this module. The GENERATED backend
 * error texts (stapel-posts' `translations/errors.es.json`, `pnpm gen:errors`)
 * are spread first for coverage by construction; the pair's own keys follow.
 */
export const postsI18nBundleEs: I18nDictionary = {
  ...postsErrorBundleEs,

  "posts.error.unknown": "Algo salió mal. Inténtalo de nuevo.",
  "posts.status.draft": "Borrador",
  "posts.status.pending_moderation": "Pendiente de aprobación",
  "posts.status.published": "Publicado",
  "posts.status.unpublished": "Despublicado",
  "posts.status.blocked": "Bloqueado",
  "posts.status.deleted": "Eliminado",
  "posts.status.unknown": "Estado desconocido",
  "posts.state.none": "Sin estado",
  "posts.attention.overdue": "Vencido",
  "posts.attention.waiting": "Esperando asignación",
  "posts.attention.open": "En curso",
  "posts.attention.paused": "En pausa",
  "posts.attention.closed": "Cerrado",
  "posts.transition.conflict": "El estado cambió mientras tanto; ahora es «{state}».",
  "posts.status_reason.declined": "No aprobado",
  "posts.status_reason.returned": "Devuelto para cambios",
  "posts.status_reason.taken_down": "Retirado",
  "posts.status_reason.withdrawn": "Retirado por el autor",
  "posts.status_reason.blocked": "Bloqueado por un moderador",
  "posts.status_reason.unknown": "Estado cambiado",
  "posts.reach.scope": "Todo el espacio",
  "posts.reach.author": "Solo el autor y quienes la gestionan",
  "posts.reach.unknown": "Audiencia desconocida",
};

/**
 * Register the Spanish bundle. The en bundle goes UNDER it (merge-priority
 * convention): a key this locale has not translated yet degrades to English,
 * never to a raw key.
 */
export function registerPostsI18nEs(engine: I18nEngine, locale = "es"): void {
  engine.registerBundle(locale, postsI18nBundleEn);
  engine.registerBundle(locale, postsI18nBundleEs);
}
