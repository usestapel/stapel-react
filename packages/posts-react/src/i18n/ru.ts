import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { postsI18nBundleEn } from "./keys.js";
import { postsErrorBundleRu } from "./generated/errors.ru.gen.js";

export { postsErrorBundleRu } from "./generated/errors.ru.gen.js";

/**
 * Russian bundle for posts-react — the `@stapel/posts-react/i18n/ru` subpath,
 * opt-in: the main entry does not import this module. The GENERATED backend
 * error texts (stapel-posts' `translations/errors.ru.json`, `pnpm gen:errors`)
 * are spread first for coverage by construction; the pair's own keys follow.
 */
export const postsI18nBundleRu: I18nDictionary = {
  ...postsErrorBundleRu,

  "posts.error.unknown": "Что-то пошло не так. Попробуйте ещё раз.",
  "posts.status.draft": "Черновик",
  "posts.status.pending_moderation": "На согласовании",
  "posts.status.published": "Опубликовано",
  "posts.status.unpublished": "Снято с публикации",
  "posts.status.blocked": "Заблокировано",
  "posts.status.deleted": "Удалено",
  "posts.status.unknown": "Неизвестный статус",
  "posts.state.none": "Без статуса",
  "posts.attention.overdue": "Просрочено",
  "posts.attention.waiting": "Ждёт исполнителя",
  "posts.attention.open": "В работе",
  "posts.attention.paused": "Приостановлено",
  "posts.attention.closed": "Закрыто",
  "posts.transition.conflict": "Статус уже изменился, сейчас он «{state}».",
  "posts.status_reason.declined": "Не одобрено",
  "posts.status_reason.returned": "Возвращено на доработку",
  "posts.status_reason.taken_down": "Снято с публикации",
  "posts.status_reason.withdrawn": "Отозвано автором",
  "posts.status_reason.blocked": "Заблокировано модератором",
  "posts.status_reason.unknown": "Статус изменён",
  "posts.reach.scope": "Все в пространстве",
  "posts.reach.author": "Только автор и те, кто обрабатывает",
  "posts.reach.unknown": "Неизвестный круг читателей",
};

/**
 * Register the Russian bundle. The en bundle goes UNDER it (merge-priority
 * convention): a key this locale has not translated yet degrades to English,
 * never to a raw key.
 */
export function registerPostsI18nRu(engine: I18nEngine, locale = "ru"): void {
  engine.registerBundle(locale, postsI18nBundleEn);
  engine.registerBundle(locale, postsI18nBundleRu);
}
