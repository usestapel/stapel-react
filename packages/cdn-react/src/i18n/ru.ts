import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { cdnErrorBundleRu } from "./generated/errors.ru.gen.js";

export { cdnErrorBundleRu } from "./generated/errors.ru.gen.js";

/**
 * Russian bundle for cdn-react — shipped as the `@stapel/cdn-react/i18n/ru`
 * subpath (i18n-shipping.md §2) so the locale is opt-in: hosts that don't
 * register it never carry these strings (the main entry does not import this
 * module — gated by size-limit and the bundle-purity test).
 *
 * TWO SOURCES, ON PURPOSE. The generated `cdnErrorBundleRu` covers the 42
 * cross-cutting keys stapel-core owns and localizes. The 14 keys stapel-cdn
 * owns are NOT in it, and cannot be: the module ships no `translations/`
 * directory at all, so the generator emits a `Partial` bundle and says so in
 * its own header (`ERRORS_LOCALE_EXEMPT_OWNERS`, the stapel-forms precedent).
 * They are authored below, beside the UI copy. When upstream ships
 * `translations/errors.ru.json`, these fourteen lines are deleted and the
 * generated bundle covers them — the keys and the texts do not move.
 */
export const cdnI18nBundleRu: I18nDictionary = {
  // Backend error codes — generated ru texts for every key core owns.
  ...cdnErrorBundleRu,

  // Backend error codes stapel-cdn owns — authored here (see the note above).
  "error.400.file_hash_required": "Не передан параметр file_hash",
  "error.400.file_type_not_allowed": "Такой тип файла загружать нельзя",
  "error.400.invalid_format": "Формат файла не поддерживается",
  "error.400.invalid_hash": "Некорректный хеш файла",
  "error.400.invalid_image_type": "Неизвестный тип изображения",
  "error.400.image_type_required": "Не указан тип изображения",
  "error.400.image_not_sanitizable":
    "Не удалось безопасно обработать это изображение, попробуйте пересохранить его",
  "error.400.image_too_many_pixels":
    "В изображении слишком много пикселей ({width}x{height}; максимум {max})",
  "error.400.too_many_refs":
    "Слишком много ссылок в одном запросе ({count}; максимум — {max})",
  "error.400.missing_fields": "Заполнены не все обязательные поля",
  "error.400.no_file": "Файл не выбран",
  "error.403.storage_quota_exceeded": "Исчерпана квота на хранение",
  "error.404.media_not_found": "Файл не найден или ссылка устарела",
  "error.404.no_images": "Обработанных изображений не найдено",
  "error.413.file_too_large": "Файл слишком большой",
  "error.503.image_decoder_unavailable":
    "Сервер сейчас не может обработать изображения {extension}",
  "error.503.image_sanitizer_busy":
    "Обработка изображений занята, повторите попытку чуть позже",
  "error.503.video_not_processed":
    "Это видео сейчас не удалось обработать, повторите попытку чуть позже",
  "error.503.video_tool_unavailable":
    "Этот сервер сейчас не может обрабатывать видео",

  // UI copy.
  "cdn.error.unknown": "С этой загрузкой что-то пошло не так",

  "cdn.pick.image": "Выберите изображение",
  "cdn.pick.images": "Добавить фото",
  "cdn.pick.replace": "Заменить",
  "cdn.pick.hint": "{formats} · до {maxMb} МБ",
  "cdn.pick.drop_hint": "Перетащите файлы сюда или нажмите, чтобы выбрать",
  "cdn.pick.drop_active": "Отпустите, чтобы добавить",
  "cdn.pick.video": "Выберите видео",
  "cdn.pick.file": "Выберите документ",

  "cdn.phase.hashing": "Читаем файл…",
  "cdn.phase.checking": "Проверяем, нет ли такого файла…",
  "cdn.phase.uploading": "Загружаем…",
  "cdn.phase.processing": "Готовим превью…",
  "cdn.phase.done": "Готово",
  "cdn.phase.canceled": "Отменено",
  "cdn.phase.failed": "Не удалось",
  "cdn.phase.queued": "Ожидает очереди",

  "cdn.outcome.deduped": "Такой файл уже загружен — повторно ничего не отправлялось",
  "cdn.outcome.variants_pending": "Превью ещё готовятся; фото сохранено",
  "cdn.outcome.dedup_skipped.no_crypto":
    "Эта страница не может посчитать хеш, поэтому проверка на дубликат пропущена",
  "cdn.outcome.dedup_skipped.unauthorized":
    "Проверка на дубликат требует входа в аккаунт; загрузка выполнена без неё",
  "cdn.outcome.dedup_skipped.check_failed":
    "Проверка на дубликат не ответила; загрузка выполнена без неё",

  "cdn.item.cancel": "Отменить",
  "cdn.item.retry": "Повторить",
  "cdn.item.remove": "Удалить",
  "cdn.item.move_earlier": "Переместить назад",
  "cdn.item.move_later": "Переместить вперёд",
  "cdn.item.cover": "Главное фото",
  "cdn.item.alt": "Загруженное фото",

  // PLURAL FAMILY. Russian selects on `{max}` and defines four categories. The
  // noun here is indeclinable, so all four texts coincide — a fact about the
  // word, not a missing translation.
  "cdn.gallery.count.one": "{used} из {max} фото",
  "cdn.gallery.count.few": "{used} из {max} фото",
  "cdn.gallery.count.many": "{used} из {max} фото",
  "cdn.gallery.count.other": "{used} из {max} фото",
  "cdn.gallery.empty": "Фото пока нет",
  "cdn.gallery.empty_hint": "Первое добавленное станет главным.",

  "cdn.attachment.image_alt": "Прикреплённое фото",
  "cdn.attachment.video_alt": "Прикреплённое видео",
  "cdn.attachment.audio_alt": "Прикреплённое аудио",
  "cdn.attachment.file_label": "Документ",
  "cdn.attachment.missing": "Это вложение больше недоступно",
  "cdn.attachment.open": "Открыть",
  "cdn.attachment.download": "Скачать",
  "cdn.attachment.duration_unmeasured": "Длительность не измерена",
  "cdn.attachment.meta_partial": "Часть сведений об этом файле прочитать не удалось",
  "cdn.attachment.meta_missing": "Сведения об этом файле прочитать не удалось",
  "cdn.attachment.variants_pending": "Превью для этого вложения ещё готовятся",

  "cdn.voice.record": "Записать голосовое сообщение",
  "cdn.voice.stop": "Остановить и прикрепить",
  "cdn.voice.cancel": "Удалить запись",
  "cdn.voice.hint": "Удерживайте, чтобы записать; отпустите, чтобы прикрепить",
  "cdn.voice.requesting": "Ждём доступ к микрофону…",
  "cdn.voice.recording": "Идёт запись",
  "cdn.voice.elapsed": "Записано: {clock}",
  "cdn.voice.level": "Уровень микрофона",
  "cdn.voice.limit_reached": "Запись остановилась на пределе {clock}",
  "cdn.voice.empty": "Слишком коротко — записать ничего не успели",
  "cdn.voice.failed.insecure_context":
    "Микрофон работает только на защищённой странице (https)",
  "cdn.voice.failed.unsupported": "Этот браузер не умеет записывать звук",
  "cdn.voice.failed.no_codec":
    "Этот браузер не записывает ни одного формата, который мы умеем хранить",
  "cdn.voice.failed.denied":
    "Доступ к микрофону запрещён — разрешите его в настройках сайта в браузере",
  "cdn.voice.failed.no_device": "Микрофон на этом устройстве не найден",
  "cdn.voice.failed.failed": "Не удалось включить микрофон",

  "cdn.bytes.b": "{value} Б",
  "cdn.bytes.kb": "{value} КБ",
  "cdn.bytes.mb": "{value} МБ",
  "cdn.bytes.gb": "{value} ГБ",

  "cdn.upload.blocked.full": "Галерея заполнена — максимум {max}",
  "cdn.upload.blocked.pending": "Дождитесь окончания загрузки",
  "cdn.upload.blocked.failed": "Удалите или повторите неудавшиеся фото",
};

/** Register the Russian bundle into a core i18n engine. */
export function registerCdnI18nRu(engine: I18nEngine, locale = "ru"): void {
  engine.registerBundle(locale, cdnI18nBundleRu);
}
